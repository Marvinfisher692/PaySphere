/**
 * Wallet Routes
 * Wallet management, transactions, and balance operations
 */

const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { query, transaction } = require('../config/database');
const { CacheService } = require('../config/redis');
const logger = require('../utils/logger');
const { authenticateToken, requireOwnership } = require('../middleware/auth');
const { body, validationResult } = require('express-validator');

const router = express.Router();

/**
 * @route   GET /api/wallet
 * @desc    Get user wallet details
 * @access  Private
 */
router.get('/', authenticateToken, async (req, res) => {
  try {
    const result = await query(
      `SELECT w.wallet_number, w.available_balance, w.ledger_balance, w.frozen_balance,
              w.currency, w.daily_limit, w.monthly_limit, w.is_active,
              w.created_at as wallet_created_at
       FROM wallets w
       WHERE w.user_id = $1`,
      [req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Wallet not found',
        code: 'WALLET_NOT_FOUND'
      });
    }

    const wallet = result.rows[0];

    // Get today's and this month's transaction totals for limits
    const todayResult = await query(
      `SELECT COALESCE(SUM(CASE WHEN transaction_type = 'debit' THEN amount ELSE 0 END), 0) as today_debit,
              COALESCE(SUM(CASE WHEN transaction_type = 'credit' THEN amount ELSE 0 END), 0) as today_credit
       FROM transactions
       WHERE wallet_id = (SELECT id FROM wallets WHERE user_id = $1)
       AND DATE(created_at) = CURRENT_DATE
       AND status = 'completed'`,
      [req.user.id]
    );

    const monthResult = await query(
      `SELECT COALESCE(SUM(CASE WHEN transaction_type = 'debit' THEN amount ELSE 0 END), 0) as month_debit,
              COALESCE(SUM(CASE WHEN transaction_type = 'credit' THEN amount ELSE 0 END), 0) as month_credit
       FROM transactions
       WHERE wallet_id = (SELECT id FROM wallets WHERE user_id = $1)
       AND DATE_TRUNC('month', created_at) = DATE_TRUNC('month', CURRENT_DATE)
       AND status = 'completed'`,
      [req.user.id]
    );

    res.json({
      success: true,
      data: {
        wallet: {
          ...wallet,
          todayDebitTotal: parseFloat(todayResult.rows[0].today_debit),
          todayCreditTotal: parseFloat(todayResult.rows[0].today_credit),
          monthDebitTotal: parseFloat(monthResult.rows[0].month_debit),
          monthCreditTotal: parseFloat(monthResult.rows[0].month_credit),
          remainingDailyLimit: wallet.daily_limit - parseFloat(todayResult.rows[0].today_debit),
          remainingMonthlyLimit: wallet.monthly_limit - parseFloat(monthResult.rows[0].month_debit)
        }
      }
    });
  } catch (error) {
    logger.error('Get wallet error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch wallet details',
      code: 'WALLET_FETCH_ERROR'
    });
  }
});

/**
 * @route   GET /api/wallet/transactions
 * @desc    Get wallet transaction history
 * @access  Private
 */
router.get('/transactions', authenticateToken, async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      type,
      status,
      category,
      startDate,
      endDate,
      search
    } = req.query;

    const offset = (page - 1) * limit;
    let whereConditions = ['w.user_id = $1'];
    let queryParams = [req.user.id];
    let paramIndex = 2;

    // Build dynamic where conditions
    if (type) {
      whereConditions.push(`t.transaction_type = $${paramIndex++}`);
      queryParams.push(type);
    }

    if (status) {
      whereConditions.push(`t.status = $${paramIndex++}`);
      queryParams.push(status);
    }

    if (category) {
      whereConditions.push(`t.category = $${paramIndex++}`);
      queryParams.push(category);
    }

    if (startDate) {
      whereConditions.push(`DATE(t.created_at) >= $${paramIndex++}`);
      queryParams.push(startDate);
    }

    if (endDate) {
      whereConditions.push(`DATE(t.created_at) <= $${paramIndex++}`);
      queryParams.push(endDate);
    }

    if (search) {
      whereConditions.push(`(t.description ILIKE $${paramIndex++} OR t.reference_number ILIKE $${paramIndex++})`);
      queryParams.push(`%${search}%`, `%${search}%`);
      paramIndex += 2;
    }

    const whereClause = whereConditions.join(' AND ');

    // Get transactions
    const transactionsResult = await query(
      `SELECT t.reference_number, t.transaction_type, t.category, t.amount, t.description,
              t.status, t.metadata, t.external_reference, t.created_at, t.completed_at
       FROM transactions t
       JOIN wallets w ON t.wallet_id = w.id
       WHERE ${whereClause}
       ORDER BY t.created_at DESC
       LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
      [...queryParams, limit, offset]
    );

    // Get total count
    const countResult = await query(
      `SELECT COUNT(*) as total
       FROM transactions t
       JOIN wallets w ON t.wallet_id = w.id
       WHERE ${whereClause}`,
      queryParams
    );

    const total = parseInt(countResult.rows[0].total);
    const totalPages = Math.ceil(total / limit);

    res.json({
      success: true,
      data: {
        transactions: transactionsResult.rows,
        pagination: {
          currentPage: parseInt(page),
          totalPages,
          totalRecords: total,
          hasNext: page < totalPages,
          hasPrev: page > 1
        }
      }
    });
  } catch (error) {
    logger.error('Get transactions error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch transactions',
      code: 'TRANSACTIONS_FETCH_ERROR'
    });
  }
});

/**
 * @route   POST /api/wallet/fund
 * @desc    Fund wallet (deposit)
 * @access  Private
 */
router.post('/fund', authenticateToken, [
  body('amount').isFloat({ gt: 0 }).withMessage('Amount must be greater than 0'),
  body('paymentMethod').isIn(['card', 'bank_transfer', 'ussd']).withMessage('Invalid payment method'),
  body('description').optional().isLength({ max: 500 })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array(),
        code: 'VALIDATION_ERROR'
      });
    }

    const { amount, paymentMethod, description } = req.body;

    // Get wallet
    const walletResult = await query(
      'SELECT id, available_balance, ledger_balance FROM wallets WHERE user_id = $1 AND is_active = true',
      [req.user.id]
    );

    if (walletResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Wallet not found or inactive',
        code: 'WALLET_NOT_FOUND'
      });
    }

    const wallet = walletResult.rows[0];
    const referenceNumber = generateReferenceNumber('FUND');

    // Create transaction record
    const transactionResult = await query(
      `INSERT INTO transactions (reference_number, wallet_id, transaction_type, category, amount, description, status, metadata)
       VALUES ($1, $2, 'credit', 'deposit', $3, $4, 'pending', $5)
       RETURNING id`,
      [referenceNumber, wallet.id, amount, description || 'Wallet funding', JSON.stringify({ paymentMethod })]
    );

    const transactionId = transactionResult.rows[0].id;

    // TODO: Process payment with payment gateway
    // For now, we'll simulate successful payment
    const paymentResult = {
      success: true,
      gatewayReference: uuidv4(),
      gatewayResponse: { status: 'success' }
    };

    if (paymentResult.success) {
      // Update transaction status and balances
      await transaction(async (client) => {
        // Update transaction
        await client.query(
          `UPDATE transactions 
           SET status = 'completed', completed_at = NOW(), 
               external_reference = $1, gateway_response = $2
           WHERE id = $3`,
          [paymentResult.gatewayReference, JSON.stringify(paymentResult.gatewayResponse), transactionId]
        );

        // Update wallet balance
        await client.query(
          `UPDATE wallets 
           SET available_balance = available_balance + $1, 
               ledger_balance = ledger_balance + $1,
               updated_at = NOW()
           WHERE id = $2`,
          [amount, wallet.id]
        );
      });

      // Clear wallet cache
      await CacheService.del(`wallet:${req.user.id}`);

      // Log successful funding
      logger.logBusiness('WALLET_FUNDED', {
        userId: req.user.id,
        amount,
        referenceNumber,
        paymentMethod,
        ip: req.ip
      });

      res.json({
        success: true,
        message: 'Wallet funded successfully',
        data: {
          referenceNumber,
          amount,
          status: 'completed',
          newBalance: parseFloat(wallet.available_balance) + amount
        }
      });
    } else {
      // Mark transaction as failed
      await query(
        `UPDATE transactions 
         SET status = 'failed', gateway_response = $1
         WHERE id = $2`,
        [JSON.stringify(paymentResult.gatewayResponse), transactionId]
      );

      res.status(400).json({
        success: false,
        message: 'Payment failed',
        code: 'PAYMENT_FAILED',
        data: paymentResult.gatewayResponse
      });
    }
  } catch (error) {
    logger.error('Fund wallet error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fund wallet',
      code: 'WALLET_FUND_ERROR'
    });
  }
});

/**
 * @route   POST /api/wallet/withdraw
 * @desc    Withdraw funds from wallet
 * @access  Private
 */
router.post('/withdraw', authenticateToken, [
  body('amount').isFloat({ gt: 0 }).withMessage('Amount must be greater than 0'),
  body('bankAccount').isObject().withMessage('Bank account details required'),
  body('description').optional().isLength({ max: 500 })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array(),
        code: 'VALIDATION_ERROR'
      });
    }

    const { amount, bankAccount, description } = req.body;

    // Get wallet with limits
    const walletResult = await query(
      `SELECT id, available_balance, ledger_balance, daily_limit, monthly_limit
       FROM wallets 
       WHERE user_id = $1 AND is_active = true`,
      [req.user.id]
    );

    if (walletResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Wallet not found or inactive',
        code: 'WALLET_NOT_FOUND'
      });
    }

    const wallet = walletResult.rows[0];

    // Check sufficient balance
    if (parseFloat(wallet.available_balance) < amount) {
      return res.status(400).json({
        success: false,
        message: 'Insufficient balance',
        code: 'INSUFFICIENT_BALANCE'
      });
    }

    // Check daily limit
    const todayDebitResult = await query(
      `SELECT COALESCE(SUM(amount), 0) as today_debit
       FROM transactions
       WHERE wallet_id = $1 AND transaction_type = 'debit' 
       AND DATE(created_at) = CURRENT_DATE AND status = 'completed'`,
      [wallet.id]
    );

    const todayDebit = parseFloat(todayDebitResult.rows[0].today_debit);
    if (todayDebit + amount > parseFloat(wallet.daily_limit)) {
      return res.status(400).json({
        success: false,
        message: 'Daily withdrawal limit exceeded',
        code: 'DAILY_LIMIT_EXCEEDED'
      });
    }

    // Check monthly limit
    const monthDebitResult = await query(
      `SELECT COALESCE(SUM(amount), 0) as month_debit
       FROM transactions
       WHERE wallet_id = $1 AND transaction_type = 'debit'
       AND DATE_TRUNC('month', created_at) = DATE_TRUNC('month', CURRENT_DATE)
       AND status = 'completed'`,
      [wallet.id]
    );

    const monthDebit = parseFloat(monthDebitResult.rows[0].month_debit);
    if (monthDebit + amount > parseFloat(wallet.monthly_limit)) {
      return res.status(400).json({
        success: false,
        message: 'Monthly withdrawal limit exceeded',
        code: 'MONTHLY_LIMIT_EXCEEDED'
      });
    }

    const referenceNumber = generateReferenceNumber('WTHD');

    // Create transaction record
    const transactionResult = await transaction(async (client) => {
      // Create transaction
      const result = await client.query(
        `INSERT INTO transactions (reference_number, wallet_id, transaction_type, category, amount, description, status, metadata)
         VALUES ($1, $2, 'debit', 'withdrawal', $3, $4, 'processing', $5)
         RETURNING id`,
        [referenceNumber, wallet.id, amount, description || 'Wallet withdrawal', JSON.stringify({ bankAccount })]
      );

      // Freeze the amount
      await client.query(
        `UPDATE wallets 
         SET available_balance = available_balance - $1,
             frozen_balance = frozen_balance + $1,
             updated_at = NOW()
         WHERE id = $2`,
        [amount, wallet.id]
      );

      return result.rows[0].id;
    });

    // TODO: Process withdrawal with payment gateway
    // For now, we'll simulate successful withdrawal
    const withdrawalResult = {
      success: true,
      gatewayReference: uuidv4(),
      gatewayResponse: { status: 'success', estimatedArrival: '24 hours' }
    };

    if (withdrawalResult.success) {
      // Complete the withdrawal
      await transaction(async (client) => {
        // Update transaction
        await client.query(
          `UPDATE transactions 
           SET status = 'completed', completed_at = NOW(),
               external_reference = $1, gateway_response = $2
           WHERE id = $3`,
          [withdrawalResult.gatewayReference, JSON.stringify(withdrawalResult.gatewayResponse), transactionResult]
        );

        // Unfreeze and deduct from ledger balance
        await client.query(
          `UPDATE wallets 
           SET frozen_balance = frozen_balance - $1,
               ledger_balance = ledger_balance - $1,
               updated_at = NOW()
           WHERE id = $2`,
          [amount, wallet.id]
        );
      });

      // Clear wallet cache
      await CacheService.del(`wallet:${req.user.id}`);

      // Log successful withdrawal
      logger.logBusiness('WALLET_WITHDRAWAL', {
        userId: req.user.id,
        amount,
        referenceNumber,
        bankAccount: bankAccount.accountNumber,
        ip: req.ip
      });

      res.json({
        success: true,
        message: 'Withdrawal processed successfully',
        data: {
          referenceNumber,
          amount,
          status: 'completed',
          estimatedArrival: withdrawalResult.gatewayResponse.estimatedArrival,
          newBalance: parseFloat(wallet.available_balance) - amount
        }
      });
    } else {
      // Reverse the transaction
      await transaction(async (client) => {
        // Update transaction status
        await client.query(
          `UPDATE transactions 
           SET status = 'failed', gateway_response = $1
           WHERE id = $2`,
          [JSON.stringify(withdrawalResult.gatewayResponse), transactionResult]
        );

        // Unfreeze the amount
        await client.query(
          `UPDATE wallets 
           SET available_balance = available_balance + $1,
               frozen_balance = frozen_balance - $1,
               updated_at = NOW()
           WHERE id = $2`,
          [amount, wallet.id]
        );
      });

      res.status(400).json({
        success: false,
        message: 'Withdrawal failed',
        code: 'WITHDRAWAL_FAILED',
        data: withdrawalResult.gatewayResponse
      });
    }
  } catch (error) {
    logger.error('Withdraw wallet error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to process withdrawal',
      code: 'WITHDRAWAL_ERROR'
    });
  }
});

/**
 * @route   POST /api/wallet/transfer
 * @desc    Transfer funds to another user
 * @access  Private
 */
router.post('/transfer', authenticateToken, [
  body('recipientWalletNumber').isLength({ min: 10, max: 10 }).withMessage('Invalid wallet number'),
  body('amount').isFloat({ gt: 0 }).withMessage('Amount must be greater than 0'),
  body('description').optional().isLength({ max: 500 })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array(),
        code: 'VALIDATION_ERROR'
      });
    }

    const { recipientWalletNumber, amount, description } = req.body;

    // Prevent self-transfer
    const initialWalletResult = await query(
      'SELECT wallet_number FROM wallets WHERE user_id = $1',
      [req.user.id]
    );

    if (initialWalletResult.rows[0].wallet_number === recipientWalletNumber) {
      return res.status(400).json({
        success: false,
        message: 'Cannot transfer to yourself',
        code: 'SELF_TRANSFER'
      });
    }

    // Get recipient wallet
    const recipientWalletResult = await query(
      `SELECT w.id, w.user_id, u.first_name, u.last_name, u.email
       FROM wallets w
       JOIN users u ON w.user_id = u.id
       WHERE w.wallet_number = $1 AND w.is_active = true AND u.is_active = true`,
      [recipientWalletNumber]
    );

    if (recipientWalletResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Recipient wallet not found',
        code: 'RECIPIENT_NOT_FOUND'
      });
    }

    const recipientWallet = recipientWalletResult.rows[0];

    // Get sender wallet
    const walletResult = await query(
      'SELECT id, available_balance FROM wallets WHERE user_id = $1 AND is_active = true',
      [req.user.id]
    );

    if (walletResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Sender wallet not found',
        code: 'SENDER_WALLET_NOT_FOUND'
      });
    }

    const senderWallet = walletResult.rows[0];

    // Check sufficient balance
    if (parseFloat(senderWallet.available_balance) < amount) {
      return res.status(400).json({
        success: false,
        message: 'Insufficient balance',
        code: 'INSUFFICIENT_BALANCE'
      });
    }

    const referenceNumber = generateReferenceNumber('TXFR');

    // Process transfer
    await transaction(async (client) => {
      // Debit sender
      await client.query(
        `INSERT INTO transactions (reference_number, wallet_id, transaction_type, category, amount, description, status, metadata)
         VALUES ($1, $2, 'debit', 'transfer', $3, $4, 'completed', $5)`,
        [
          referenceNumber + '-OUT',
          senderWallet.id,
          amount,
          description || `Transfer to ${recipientWallet.first_name} ${recipientWallet.last_name}`,
          JSON.stringify({
            type: 'transfer_out',
            recipientWalletNumber,
            recipientName: `${recipientWallet.first_name} ${recipientWallet.last_name}`
          })
        ]
      );

      // Credit recipient
      await client.query(
        `INSERT INTO transactions (reference_number, wallet_id, transaction_type, category, amount, description, status, metadata)
         VALUES ($1, $2, 'credit', 'transfer', $3, $4, 'completed', $5)`,
        [
          referenceNumber + '-IN',
          recipientWallet.id,
          amount,
          description || `Transfer from ${req.user.firstName} ${req.user.lastName}`,
          JSON.stringify({
            type: 'transfer_in',
            senderWalletNumber: initialWalletResult.rows[0].wallet_number,
            senderName: `${req.user.firstName} ${req.user.lastName}`
          })
        ]
      );

      // Update sender balance
      await client.query(
        `UPDATE wallets 
         SET available_balance = available_balance - $1,
             ledger_balance = ledger_balance - $1,
             updated_at = NOW()
         WHERE id = $2`,
        [amount, senderWallet.id]
      );

      // Update recipient balance
      await client.query(
        `UPDATE wallets 
         SET available_balance = available_balance + $1,
             ledger_balance = ledger_balance + $1,
             updated_at = NOW()
         WHERE id = $2`,
        [amount, recipientWallet.id]
      );
    });

    // Clear wallet caches
    await CacheService.del(`wallet:${req.user.id}`);
    await CacheService.del(`wallet:${recipientWallet.user_id}`);

    // Log transfer
    logger.logBusiness('WALLET_TRANSFER', {
      userId: req.user.id,
      recipientId: recipientWallet.user_id,
      amount,
      referenceNumber,
      recipientWalletNumber,
      ip: req.ip
    });

    // TODO: Send notification to recipient

    res.json({
      success: true,
      message: 'Transfer successful',
      data: {
        referenceNumber,
        amount,
        recipient: {
          name: `${recipientWallet.first_name} ${recipientWallet.last_name}`,
          walletNumber: recipientWalletNumber
        },
        newBalance: parseFloat(senderWallet.available_balance) - amount
      }
    });
  } catch (error) {
    logger.error('Transfer error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Transfer failed',
      code: 'TRANSFER_ERROR'
    });
  }
});

/**
 * @route   GET /api/wallet/statement
 * @desc    Generate wallet statement
 * @access  Private
 */
router.get('/statement', authenticateToken, async (req, res) => {
  try {
    const { startDate, endDate, format = 'pdf' } = req.query;

    if (!startDate || !endDate) {
      return res.status(400).json({
        success: false,
        message: 'Start date and end date are required',
        code: 'DATES_REQUIRED'
      });
    }

    // Get statement data
    const transactionsResult = await query(
      `SELECT reference_number, transaction_type, category, amount, description,
              status, created_at, completed_at
       FROM transactions
       WHERE wallet_id = (SELECT id FROM wallets WHERE user_id = $1)
       AND DATE(created_at) BETWEEN $2 AND $3
       ORDER BY created_at DESC`,
      [req.user.id, startDate, endDate]
    );

    // Get opening and closing balances
    const balanceResult = await query(
      `SELECT 
              (SELECT COALESCE(SUM(CASE WHEN transaction_type = 'credit' THEN amount ELSE -amount END), 0)
               FROM transactions
               WHERE wallet_id = (SELECT id FROM wallets WHERE user_id = $1)
               AND created_at < $2) as opening_balance,
              (SELECT COALESCE(SUM(CASE WHEN transaction_type = 'credit' THEN amount ELSE -amount END), 0)
               FROM transactions
               WHERE wallet_id = (SELECT id FROM wallets WHERE user_id = $1)
               AND DATE(created_at) BETWEEN $2 AND $3) as period_balance`,
      [req.user.id, startDate]
    );

    const statementData = {
      period: { startDate, endDate },
      transactions: transactionsResult.rows,
      openingBalance: parseFloat(balanceResult.rows[0].opening_balance),
      periodBalance: parseFloat(balanceResult.rows[0].period_balance),
      generatedAt: new Date().toISOString()
    };

    // Store statement record
    const statementResult = await query(
      `INSERT INTO statements (user_id, statement_type, period_start, period_end, statement_data, file_format)
       VALUES ($1, 'wallet', $2, $3, $4, $5)
       RETURNING id, generated_at`,
      [req.user.id, startDate, endDate, JSON.stringify(statementData), format]
    );

    // TODO: Generate actual PDF/Excel file
    const fileUrl = `/statements/${statementResult.rows[0].id}.${format}`;

    res.json({
      success: true,
      message: 'Statement generated successfully',
      data: {
        statementId: statementResult.rows[0].id,
        fileUrl,
        format,
        period: { startDate, endDate },
        transactionCount: transactionsResult.rows.length,
        openingBalance: statementData.openingBalance,
        periodBalance: statementData.periodBalance,
        generatedAt: statementResult.rows[0].generated_at
      }
    });
  } catch (error) {
    logger.error('Generate statement error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to generate statement',
      code: 'STATEMENT_ERROR'
    });
  }
});

/**
 * Generate unique reference number
 * @param {string} prefix - Reference prefix
 * @returns {string} Reference number
 */
function generateReferenceNumber(prefix) {
  const timestamp = Date.now().toString();
  const random = Math.floor(Math.random() * 1000).toString().padStart(3, '0');
  return `AJ${prefix}${timestamp}${random}`;
}

module.exports = router;
