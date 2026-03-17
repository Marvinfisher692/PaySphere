/**
 * Groups Routes
 * Ajo/Esusu group management, contributions, and payouts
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
 * @route   POST /api/groups
 * @desc    Create a new Ajo group
 * @access  Private
 */
router.post('/', authenticateToken, [
  body('name').trim().isLength({ min: 3, max: 200 }).withMessage('Group name must be 3-200 characters'),
  body('description').optional().trim().isLength({ max: 1000 }),
  body('groupType').isIn(['rotating_savings', 'fixed_deposit', 'investment']).withMessage('Invalid group type'),
  body('contributionAmount').isFloat({ gt: 0 }).withMessage('Contribution amount must be greater than 0'),
  body('contributionFrequency').isIn(['daily', 'weekly', 'monthly', 'quarterly']).withMessage('Invalid frequency'),
  body('contributionDay').optional().isInt({ min: 1, max: 31 }).withMessage('Invalid contribution day'),
  body('maxMembers').isInt({ min: 2, max: 50 }).withMessage('Group must have 2-50 members'),
  body('startDate').isISO8601().toDate(),
  body('endDate').isISO8601().toDate(),
  body('payoutOrder').isIn(['rotating', 'random', 'bid', 'custom']).withMessage('Invalid payout order'),
  body('managementFeeRate').optional().isFloat({ min: 0, max: 0.1 }).withMessage('Fee rate must be 0-10%'),
  body('isPrivate').optional().isBoolean()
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

    const {
      name,
      description,
      groupType,
      contributionAmount,
      contributionFrequency,
      contributionDay,
      maxMembers,
      startDate,
      endDate,
      payoutOrder,
      managementFeeRate = 0.02, // Default 2%
      isPrivate = false
    } = req.body;

    // Validate dates
    if (new Date(startDate) < new Date()) {
      return res.status(400).json({
        success: false,
        message: 'Start date cannot be in the past',
        code: 'INVALID_START_DATE'
      });
    }

    if (new Date(endDate) <= new Date(startDate)) {
      return res.status(400).json({
        success: false,
        message: 'End date must be after start date',
        code: 'INVALID_END_DATE'
      });
    }

    // Generate join code for public groups
    const joinCode = isPrivate ? null : generateJoinCode();

    // Create group
    const groupResult = await transaction(async (client) => {
      // Insert group
      const groupResult = await client.query(
        `INSERT INTO groups (name, description, creator_id, group_type, contribution_amount,
                              contribution_frequency, contribution_day, max_members, start_date, end_date,
                              payout_order, management_fee_rate, is_private, join_code, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'active')
         RETURNING id, created_at`,
        [
          name, description, req.user.id, groupType, contributionAmount,
          contributionFrequency, contributionDay, maxMembers, startDate, endDate,
          payoutOrder, managementFeeRate, isPrivate, joinCode
        ]
      );

      const groupId = groupResult.rows[0].id;

      // Add creator as admin member
      await client.query(
        `INSERT INTO group_members (group_id, user_id, role, payout_position, is_active)
         VALUES ($1, $2, 'admin', 1, true)`,
        [groupId, req.user.id]
      );

      // Create payout schedule for rotating groups
      if (payoutOrder === 'rotating') {
        await createRotatingPayoutSchedule(client, groupId, maxMembers, startDate, endDate, contributionFrequency);
      }

      return groupResult.rows[0];
    });

    // Log group creation
    logger.logBusiness('GROUP_CREATED', {
      groupId: groupResult.id,
      creatorId: req.user.id,
      name,
      groupType,
      contributionAmount,
      maxMembers,
      ip: req.ip
    });

    res.status(201).json({
      success: true,
      message: 'Group created successfully',
      data: {
        group: {
          id: groupResult.id,
          name,
          description,
          groupType,
          contributionAmount,
          contributionFrequency,
          maxMembers,
          currentMembers: 1,
          startDate,
          endDate,
          payoutOrder,
          managementFeeRate,
          isPrivate,
          joinCode,
          status: 'active',
          createdAt: groupResult.created_at
        }
      }
    });
  } catch (error) {
    logger.error('Create group error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to create group',
      code: 'GROUP_CREATE_ERROR'
    });
  }
});

/**
 * @route   GET /api/groups
 * @desc    Get user's groups
 * @access  Private
 */
router.get('/', authenticateToken, async (req, res) => {
  try {
    const { status, page = 1, limit = 20 } = req.query;
    const offset = (page - 1) * limit;

    let whereClause = 'gm.user_id = $1';
    const queryParams = [req.user.id];

    if (status) {
      whereClause += ' AND g.status = $2';
      queryParams.push(status);
    }

    // Get groups
    const groupsResult = await query(
      `SELECT g.id, g.name, g.description, g.group_type, g.contribution_amount,
              g.contribution_frequency, g.max_members, g.current_members, g.start_date, g.end_date,
              g.payout_order, g.management_fee_rate, g.is_private, g.join_code, g.status,
              g.created_at, gm.role, gm.payout_position, gm.total_contributions, gm.total_received,
              u.first_name as creator_first_name, u.last_name as creator_last_name
       FROM groups g
       JOIN group_members gm ON g.id = gm.group_id
       JOIN users u ON g.creator_id = u.id
       WHERE ${whereClause}
       ORDER BY g.created_at DESC
       LIMIT $${queryParams.length + 1} OFFSET $${queryParams.length + 2}`,
      [...queryParams, limit, offset]
    );

    // Get total count
    const countResult = await query(
      `SELECT COUNT(*) as total
       FROM groups g
       JOIN group_members gm ON g.id = gm.group_id
       WHERE ${whereClause}`,
      queryParams
    );

    const total = parseInt(countResult.rows[0].total);
    const totalPages = Math.ceil(total / limit);

    res.json({
      success: true,
      data: {
        groups: groupsResult.rows,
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
    logger.error('Get groups error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch groups',
      code: 'GROUPS_FETCH_ERROR'
    });
  }
});

/**
 * @route   GET /api/groups/:groupId
 * @desc    Get group details
 * @access  Private
 */
router.get('/:groupId', authenticateToken, async (req, res) => {
  try {
    const { groupId } = req.params;

    // Check if user is member of the group
    const membershipResult = await query(
      'SELECT id FROM group_members WHERE group_id = $1 AND user_id = $2 AND is_active = true',
      [groupId, req.user.id]
    );

    if (membershipResult.rows.length === 0) {
      return res.status(403).json({
        success: false,
        message: 'Access denied to this group',
        code: 'GROUP_ACCESS_DENIED'
      });
    }

    // Get group details
    const groupResult = await query(
      `SELECT g.*, u.first_name as creator_first_name, u.last_name as creator_last_name,
              u.email as creator_email
       FROM groups g
       JOIN users u ON g.creator_id = u.id
       WHERE g.id = $1`,
      [groupId]
    );

    if (groupResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Group not found',
        code: 'GROUP_NOT_FOUND'
      });
    }

    const group = groupResult.rows[0];

    // Get group members
    const membersResult = await query(
      `SELECT gm.*, u.first_name, u.last_name, u.email, u.avatar_url
       FROM group_members gm
       JOIN users u ON gm.user_id = u.id
       WHERE gm.group_id = $1 AND gm.is_active = true
       ORDER BY gm.payout_position ASC, gm.joined_at ASC`,
      [groupId]
    );

    // Get contribution summary
    const contributionResult = await query(
      `SELECT COUNT(*) as total_contributions,
              SUM(CASE WHEN c.status = 'paid' THEN c.contribution_amount ELSE 0 END) as total_paid,
              SUM(CASE WHEN c.status = 'pending' THEN c.contribution_amount ELSE 0 END) as total_pending,
              COUNT(CASE WHEN c.status = 'missed' THEN 1 END) as missed_contributions
       FROM contributions c
       WHERE c.group_id = $1`,
      [groupId]
    );

    // Get upcoming contributions
    const upcomingResult = await query(
      `SELECT c.*, u.first_name, u.last_name
       FROM contributions c
       JOIN group_members gm ON c.member_id = gm.id
       JOIN users u ON gm.user_id = u.id
       WHERE c.group_id = $1 AND c.status = 'pending' AND c.scheduled_date <= CURRENT_DATE + INTERVAL '7 days'
       ORDER BY c.scheduled_date ASC
       LIMIT 10`,
      [groupId]
    );

    res.json({
      success: true,
      data: {
        group: {
          ...group,
          members: membersResult.rows,
          contributionSummary: contributionResult.rows[0],
          upcomingContributions: upcomingResult.rows
        }
      }
    });
  } catch (error) {
    logger.error('Get group error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch group details',
      code: 'GROUP_FETCH_ERROR'
    });
  }
});

/**
 * @route   POST /api/groups/:groupId/join
 * @desc    Join a group
 * @access  Private
 */
router.post('/:groupId/join', authenticateToken, [
  body('joinCode').optional().isLength({ min: 5, max: 10 })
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

    const { groupId } = req.params;
    const { joinCode } = req.body;

    // Get group details
    const groupResult = await query(
      'SELECT * FROM groups WHERE id = $1 AND status = $2',
      [groupId, 'active']
    );

    if (groupResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Group not found or inactive',
        code: 'GROUP_NOT_FOUND'
      });
    }

    const group = groupResult.rows[0];

    // Check if group is private and join code is required
    if (group.is_private && (!joinCode || joinCode !== group.join_code)) {
      return res.status(403).json({
        success: false,
        message: 'Invalid join code',
        code: 'INVALID_JOIN_CODE'
      });
    }

    // Check if user is already a member
    const existingMemberResult = await query(
      'SELECT id FROM group_members WHERE group_id = $1 AND user_id = $2',
      [groupId, req.user.id]
    );

    if (existingMemberResult.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'Already a member of this group',
        code: 'ALREADY_MEMBER'
      });
    }

    // Check if group is full
    if (group.current_members >= group.max_members) {
      return res.status(400).json({
        success: false,
        message: 'Group is full',
        code: 'GROUP_FULL'
      });
    }

    // Add member to group
    await transaction(async (client) => {
      // Get next payout position
      const positionResult = await client.query(
        'SELECT COALESCE(MAX(payout_position), 0) + 1 as next_position FROM group_members WHERE group_id = $1',
        [groupId]
      );

      const nextPosition = positionResult.rows[0].next_position;

      // Add member
      await client.query(
        `INSERT INTO group_members (group_id, user_id, role, payout_position, is_active)
         VALUES ($1, $2, 'member', $3, true)`,
        [groupId, req.user.id, nextPosition]
      );

      // Update group member count
      await client.query(
        'UPDATE groups SET current_members = current_members + 1 WHERE id = $1',
        [groupId]
      );

      // Create contribution schedule for new member
      await createMemberContributionSchedule(client, groupId, req.user.id, group);
    });

    // Log group join
    logger.logBusiness('GROUP_JOINED', {
      groupId,
      userId: req.user.id,
      groupName: group.name,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Successfully joined the group'
    });
  } catch (error) {
    logger.error('Join group error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to join group',
      code: 'GROUP_JOIN_ERROR'
    });
  }
});

/**
 * @route   POST /api/groups/:groupId/contribute
 * @desc    Make a contribution to group
 * @access  Private
 */
router.post('/:groupId/contribute', authenticateToken, [
  body('amount').optional().isFloat({ gt: 0 }),
  body('paymentMethod').isIn(['wallet', 'bank_transfer', 'card']).withMessage('Invalid payment method')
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

    const { groupId } = req.params;
    const { amount, paymentMethod } = req.body;

    // Get member details
    const memberResult = await query(
      `SELECT gm.id, gm.user_id, g.contribution_amount, g.contribution_frequency,
              g.management_fee_rate, w.available_balance
       FROM group_members gm
       JOIN groups g ON gm.group_id = g.id
       JOIN wallets w ON gm.user_id = w.user_id
       WHERE gm.group_id = $1 AND gm.user_id = $2 AND gm.is_active = true`,
      [groupId, req.user.id]
    );

    if (memberResult.rows.length === 0) {
      return res.status(403).json({
        success: false,
        message: 'Not a member of this group',
        code: 'NOT_MEMBER'
      });
    }

    const member = memberResult.rows[0];
    const contributionAmount = amount || member.contribution_amount;

    // Check wallet balance for wallet payments
    if (paymentMethod === 'wallet' && parseFloat(member.available_balance) < contributionAmount) {
      return res.status(400).json({
        success: false,
        message: 'Insufficient wallet balance',
        code: 'INSUFFICIENT_BALANCE'
      });
    }

    // Get pending contribution
    const pendingContributionResult = await query(
      `SELECT id, scheduled_date, late_fee_rate
       FROM contributions
       WHERE member_id = $1 AND status = 'pending'
       ORDER BY scheduled_date ASC
       LIMIT 1`,
      [member.id]
    );

    if (pendingContributionResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'No pending contributions found',
        code: 'NO_PENDING_CONTRIBUTION'
      });
    }

    const pendingContribution = pendingContributionResult.rows[0];
    let lateFee = 0;

    // Calculate late fee if contribution is overdue
    if (new Date() > new Date(pendingContribution.scheduled_date)) {
      lateFee = contributionAmount * 0.01; // 1% late fee
    }

    const totalAmount = contributionAmount + lateFee;

    // Process contribution
    await transaction(async (client) => {
      // Create transaction record
      const transactionResult = await client.query(
        `INSERT INTO transactions (reference_number, wallet_id, transaction_type, category, amount, description, status, metadata)
         VALUES ($1, (SELECT id FROM wallets WHERE user_id = $2), 'debit', 'contribution', $3, $4, 'completed', $5)
         RETURNING id`,
        [
          generateReferenceNumber('CONTRIB'),
          req.user.id,
          totalAmount,
          `Contribution to group ${groupId}`,
          JSON.stringify({
            groupId,
            contributionAmount,
            lateFee,
            paymentMethod
          })
        ]
      );

      // Update contribution
      await client.query(
        `UPDATE contributions 
         SET contribution_amount = $1, paid_date = NOW(), status = 'paid', 
             late_fee_amount = $2, transaction_id = $3
         WHERE id = $4`,
        [contributionAmount, lateFee, transactionResult.rows[0].id, pendingContribution.id]
      );

      // Update wallet balance for wallet payments
      if (paymentMethod === 'wallet') {
        await client.query(
          `UPDATE wallets 
           SET available_balance = available_balance - $1,
               ledger_balance = ledger_balance - $1
           WHERE user_id = $2`,
          [totalAmount, req.user.id]
        );
      }

      // Update member totals
      await client.query(
        `UPDATE group_members 
         SET total_contributions = total_contributions + $1,
             pending_contributions = pending_contributions - $1
         WHERE id = $2`,
        [contributionAmount, member.id]
      );

      // Process management fee
      if (member.management_fee_rate > 0) {
        const managementFee = contributionAmount * member.management_fee_rate;
        await client.query(
          `INSERT INTO admin_earnings (admin_id, group_id, earning_type, amount, rate, transaction_id, description)
           VALUES ((SELECT creator_id FROM groups WHERE id = $1), $1, 'management_fee', $2, $3, $4, $5)`,
          [
            groupId,
            managementFee,
            member.management_fee_rate,
            transactionResult.rows[0].id,
            `Management fee from contribution`
          ]
        );
      }
    });

    // Clear cache
    await CacheService.del(`wallet:${req.user.id}`);

    // Log contribution
    logger.logBusiness('CONTRIBUTION_MADE', {
      groupId,
      userId: req.user.id,
      amount: contributionAmount,
      lateFee,
      paymentMethod,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Contribution successful',
      data: {
        contributionAmount,
        lateFee,
        totalAmount,
        paymentMethod
      }
    });
  } catch (error) {
    logger.error('Contribution error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to process contribution',
      code: 'CONTRIBUTION_ERROR'
    });
  }
});

/**
 * @route   GET /api/groups/:groupId/payouts
 * @desc    Get group payout schedule
 * @access  Private
 */
router.get('/:groupId/payouts', authenticateToken, async (req, res) => {
  try {
    const { groupId } = req.params;

    // Check if user is member of the group
    const membershipResult = await query(
      'SELECT id FROM group_members WHERE group_id = $1 AND user_id = $2 AND is_active = true',
      [groupId, req.user.id]
    );

    if (membershipResult.rows.length === 0) {
      return res.status(403).json({
        success: false,
        message: 'Access denied to this group',
        code: 'GROUP_ACCESS_DENIED'
      });
    }

    // Get payout schedule
    const payoutResult = await query(
      `SELECT ps.*, u.first_name, u.last_name, u.email
       FROM payout_schedule ps
       JOIN group_members gm ON ps.member_id = gm.id
       JOIN users u ON gm.user_id = u.id
       WHERE ps.group_id = $1
       ORDER BY ps.scheduled_date ASC`,
      [groupId]
    );

    res.json({
      success: true,
      data: {
        payouts: payoutResult.rows
      }
    });
  } catch (error) {
    logger.error('Get payouts error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch payout schedule',
      code: 'PAYOUTS_FETCH_ERROR'
    });
  }
});

/**
 * @route   POST /api/groups/:groupId/request-payout
 * @desc    Request early payout (only scheduled contribution amount is locked)
 * @access  Private
 */
router.post('/:groupId/request-payout', authenticateToken, async (req, res) => {
  try {
    const { groupId } = req.params;

    // Get member details
    const memberResult = await query(
      `SELECT gm.id, gm.user_id, gm.payout_position, gm.total_contributions,
              g.contribution_amount, g.current_members, g.payout_order
       FROM group_members gm
       JOIN groups g ON gm.group_id = g.id
       WHERE gm.group_id = $1 AND gm.user_id = $2 AND gm.is_active = true`,
      [groupId, req.user.id]
    );

    if (memberResult.rows.length === 0) {
      return res.status(403).json({
        success: false,
        message: 'Not a member of this group',
        code: 'NOT_MEMBER'
      });
    }

    const member = memberResult.rows[0];

    // Check if user has upcoming payout
    const payoutResult = await query(
      `SELECT id, scheduled_date, payout_amount, status
       FROM payout_schedule
       WHERE member_id = $1 AND status IN ('scheduled', 'processing')
       ORDER BY scheduled_date ASC
       LIMIT 1`,
      [member.id]
    );

    if (payoutResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'No scheduled payout found',
        code: 'NO_SCHEDULED_PAYOUT'
      });
    }

    const payout = payoutResult.rows[0];

    // Only allow early payout if not already in processing
    if (payout.status === 'processing') {
      return res.status(400).json({
        success: false,
        message: 'Payout already being processed',
        code: 'PAYOUT_PROCESSING'
      });
    }

    // Calculate early payout amount (only scheduled contributions, not full payout)
    const scheduledContributions = member.contribution_amount * member.current_members;
    const earlyPayoutFee = scheduledContributions * 0.02; // 2% early payout fee
    const finalPayoutAmount = scheduledContributions - earlyPayoutFee;

    // Process early payout
    await transaction(async (client) => {
      // Update payout schedule
      await client.query(
        `UPDATE payout_schedule 
         SET status = 'processing', early_payout = true, early_payout_fee = $1
         WHERE id = $2`,
        [earlyPayoutFee, payout.id]
      );

      // Create transaction for payout
      const transactionResult = await client.query(
        `INSERT INTO transactions (reference_number, wallet_id, transaction_type, category, amount, description, status, metadata)
         VALUES ($1, (SELECT id FROM wallets WHERE user_id = $2), 'credit', 'payout', $3, $4, 'completed', $5)
         RETURNING id`,
        [
          generateReferenceNumber('PAYOUT'),
          req.user.id,
          finalPayoutAmount,
          `Early payout from group ${groupId}`,
          JSON.stringify({
            groupId,
            originalPayoutAmount: payout.payout_amount,
            earlyPayoutFee,
            finalPayoutAmount
          })
        ]
      );

      // Update wallet balance
      await client.query(
        `UPDATE wallets 
         SET available_balance = available_balance + $1,
             ledger_balance = ledger_balance + $1
         WHERE user_id = $2`,
        [finalPayoutAmount, req.user.id]
      );

      // Mark payout as completed
      await client.query(
        `UPDATE payout_schedule 
         SET status = 'completed', actual_payout_date = NOW(), transaction_id = $1
         WHERE id = $2`,
        [transactionResult.rows[0].id, payout.id]
      );

      // Update member totals
      await client.query(
        `UPDATE group_members 
         SET total_received = total_received + $1
         WHERE id = $2`,
        [finalPayoutAmount, member.id]
      );
    });

    // Clear wallet cache
    await CacheService.del(`wallet:${req.user.id}`);

    // Log early payout
    logger.logBusiness('EARLY_PAYOUT', {
      groupId,
      userId: req.user.id,
      originalAmount: payout.payout_amount,
      earlyPayoutFee,
      finalAmount: finalPayoutAmount,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Early payout processed successfully',
      data: {
        originalPayoutAmount: payout.payout_amount,
        earlyPayoutFee,
        finalPayoutAmount,
        scheduledDate: payout.scheduled_date
      }
    });
  } catch (error) {
    logger.error('Early payout error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to process early payout',
      code: 'EARLY_PAYOUT_ERROR'
    });
  }
});

/**
 * Create rotating payout schedule for a group
 * @param {Object} client - Database client
 * @param {string} groupId - Group ID
 * @param {number} maxMembers - Maximum members
 * @param {Date} startDate - Start date
 * @param {Date} endDate - End date
 * @param {string} frequency - Contribution frequency
 */
async function createRotatingPayoutSchedule(client, groupId, maxMembers, startDate, endDate, frequency) {
  const totalPayouts = Math.min(maxMembers, 12); // Maximum 12 months for rotating groups
  const intervalMs = getFrequencyIntervalMs(frequency);
  const payoutAmount = 0; // Will be calculated based on contributions

  for (let i = 1; i <= totalPayouts; i++) {
    const scheduledDate = new Date(startDate.getTime() + (i - 1) * intervalMs);
    
    if (scheduledDate > endDate) break;

    await client.query(
      `INSERT INTO payout_schedule (group_id, member_id, payout_amount, scheduled_date, status)
       SELECT $1, id, $2, $3, 'scheduled'
       FROM group_members 
       WHERE group_id = $1 AND payout_position = $4`,
      [groupId, payoutAmount, scheduledDate, i]
    );
  }
}

/**
 * Create contribution schedule for a new member
 * @param {Object} client - Database client
 * @param {string} groupId - Group ID
 * @param {string} userId - User ID
 * @param {Object} group - Group details
 */
async function createMemberContributionSchedule(client, groupId, userId, group) {
  const memberResult = await client.query(
    'SELECT id FROM group_members WHERE group_id = $1 AND user_id = $2',
    [groupId, userId]
  );

  const memberId = memberResult.rows[0].id;
  const intervalMs = getFrequencyIntervalMs(group.contribution_frequency);
  const totalContributions = calculateTotalContributions(group.start_date, group.end_date, intervalMs);

  for (let i = 0; i < totalContributions; i++) {
    const scheduledDate = new Date(group.start_date.getTime() + i * intervalMs);
    
    if (scheduledDate > group.end_date) break;

    await client.query(
      `INSERT INTO contributions (group_id, member_id, contribution_amount, scheduled_date, status)
       VALUES ($1, $2, $3, $4, 'pending')`,
      [groupId, memberId, group.contribution_amount, scheduledDate]
    );
  }
}

/**
 * Get frequency interval in milliseconds
 * @param {string} frequency - Contribution frequency
 * @returns {number} Interval in milliseconds
 */
function getFrequencyIntervalMs(frequency) {
  switch (frequency) {
    case 'daily': return 24 * 60 * 60 * 1000;
    case 'weekly': return 7 * 24 * 60 * 60 * 1000;
    case 'monthly': return 30 * 24 * 60 * 60 * 1000;
    case 'quarterly': return 90 * 24 * 60 * 60 * 1000;
    default: return 30 * 24 * 60 * 60 * 1000;
  }
}

/**
 * Calculate total number of contributions
 * @param {Date} startDate - Start date
 * @param {Date} endDate - End date
 * @param {number} intervalMs - Interval in milliseconds
 * @returns {number} Total contributions
 */
function calculateTotalContributions(startDate, endDate, intervalMs) {
  const totalTime = endDate.getTime() - startDate.getTime();
  return Math.floor(totalTime / intervalMs);
}

/**
 * Generate unique join code
 * @returns {string} Join code
 */
function generateJoinCode() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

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
