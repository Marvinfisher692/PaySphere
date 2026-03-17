/**
 * Authentication Routes
 * User registration, login, logout, and password management
 */

const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../config/database');
const { CacheService } = require('../config/redis');
const logger = require('../utils/logger');
const { authenticateToken, rateLimit } = require('../middleware/auth');
const { body, validationResult } = require('express-validator');

const router = express.Router();

/**
 * @route   POST /api/auth/register
 * @desc    Register a new user
 * @access  Public
 */
router.post('/register', [
  rateLimit(15 * 60 * 1000, 5), // 5 requests per 15 minutes
  body('email').isEmail().normalizeEmail(),
  body('phone').isMobilePhone('any').withMessage('Invalid phone number'),
  body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
  body('firstName').trim().isLength({ min: 2, max: 100 }),
  body('lastName').trim().isLength({ min: 2, max: 100 }),
  body('dateOfBirth').optional().isISO8601().toDate()
], async (req, res) => {
  try {
    // Validate request
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array(),
        code: 'VALIDATION_ERROR'
      });
    }

    const { email, phone, password, firstName, lastName, dateOfBirth } = req.body;

    // Check if user already exists
    const existingUser = await query(
      'SELECT id FROM users WHERE email = $1 OR phone = $2',
      [email, phone]
    );

    if (existingUser.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: 'User with this email or phone already exists',
        code: 'USER_EXISTS'
      });
    }

    // Hash password
    const saltRounds = parseInt(process.env.BCRYPT_ROUNDS) || 12;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    // Generate referral code
    const referralCode = generateReferralCode();

    // Create user
    const result = await query(
      `INSERT INTO users (email, phone, password_hash, first_name, last_name, date_of_birth)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, email, phone, first_name, last_name, created_at`,
      [email, phone, passwordHash, firstName, lastName, dateOfBirth]
    );

    const user = result.rows[0];

    // Create wallet for user
    const walletNumber = generateWalletNumber();
    await query(
      `INSERT INTO wallets (user_id, wallet_number)
       VALUES ($1, $2)`,
      [user.id, walletNumber]
    );

    // Create referral record
    await query(
      `INSERT INTO referrals (referrer_id, referral_code, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '1 year')`,
      [user.id, referralCode]
    );

    // Generate JWT tokens
    const tokens = generateTokens(user);

    // Cache user data
    await CacheService.set(`user:${user.id}`, user, 300);

    // Log registration
    logger.logBusiness('USER_REGISTERED', {
      userId: user.id,
      email,
      phone,
      ip: req.ip,
      userAgent: req.get('User-Agent')
    });

    res.status(201).json({
      success: true,
      message: 'Registration successful',
      data: {
        user: {
          id: user.id,
          email: user.email,
          phone: user.phone,
          firstName: user.first_name,
          lastName: user.last_name,
          referralCode
        },
        walletNumber,
        tokens
      }
    });
  } catch (error) {
    logger.error('Registration error', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'Registration failed',
      code: 'REGISTRATION_ERROR'
    });
  }
});

/**
 * @route   POST /api/auth/login
 * @desc    Login user
 * @access  Public
 */
router.post('/login', [
  rateLimit(15 * 60 * 1000, 10), // 10 requests per 15 minutes
  body('email').isEmail().normalizeEmail(),
  body('password').notEmpty()
], async (req, res) => {
  try {
    // Validate request
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array(),
        code: 'VALIDATION_ERROR'
      });
    }

    const { email, password, deviceId, deviceName, deviceType } = req.body;

    // Get user with wallet
    const result = await query(
      `SELECT u.id, u.email, u.phone, u.password_hash, u.first_name, u.last_name, 
              u.is_active, u.email_verified, u.phone_verified, u.last_login_at,
              w.wallet_number, w.available_balance, w.ledger_balance
       FROM users u
       LEFT JOIN wallets w ON u.id = w.user_id
       WHERE u.email = $1`,
      [email]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials',
        code: 'INVALID_CREDENTIALS'
      });
    }

    const user = result.rows[0];

    // Check if user is active
    if (!user.is_active) {
      return res.status(401).json({
        success: false,
        message: 'Account is deactivated',
        code: 'ACCOUNT_DEACTIVATED'
      });
    }

    // Verify password
    const isValidPassword = await bcrypt.compare(password, user.password_hash);
    if (!isValidPassword) {
      logger.logSecurity('LOGIN_FAILED', {
        email,
        ip: req.ip,
        userAgent: req.get('User-Agent')
      });
      
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials',
        code: 'INVALID_CREDENTIALS'
      });
    }

    // Update last login
    await query(
      'UPDATE users SET last_login_at = NOW() WHERE id = $1',
      [user.id]
    );

    // Register device if provided
    if (deviceId && deviceName && deviceType) {
      await registerDevice(user.id, deviceId, deviceName, deviceType, req);
    }

    // Generate JWT tokens
    const tokens = generateTokens(user);

    // Cache user data
    await CacheService.set(`user:${user.id}`, {
      id: user.id,
      email: user.email,
      phone: user.phone,
      firstName: user.first_name,
      lastName: user.last_name,
      is_active: user.is_active,
      email_verified: user.email_verified,
      phone_verified: user.phone_verified
    }, 300);

    // Log successful login
    logger.logBusiness('USER_LOGIN', {
      userId: user.id,
      email,
      ip: req.ip,
      userAgent: req.get('User-Agent')
    });

    res.json({
      success: true,
      message: 'Login successful',
      data: {
        user: {
          id: user.id,
          email: user.email,
          phone: user.phone,
          firstName: user.first_name,
          lastName: user.last_name,
          emailVerified: user.email_verified,
          phoneVerified: user.phone_verified,
          lastLogin: user.last_login_at
        },
        wallet: {
          walletNumber: user.wallet_number,
          availableBalance: user.available_balance,
          ledgerBalance: user.ledger_balance
        },
        tokens
      }
    });
  } catch (error) {
    logger.error('Login error', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'Login failed',
      code: 'LOGIN_ERROR'
    });
  }
});

/**
 * @route   POST /api/auth/refresh
 * @desc    Refresh access token
 * @access  Public
 */
router.post('/refresh', [
  body('refreshToken').notEmpty()
], async (req, res) => {
  try {
    const { refreshToken } = req.body;

    if (!refreshToken) {
      return res.status(400).json({
        success: false,
        message: 'Refresh token required',
        code: 'REFRESH_TOKEN_REQUIRED'
      });
    }

    // Verify refresh token
    const decoded = jwt.verify(refreshToken, process.env.JWT_REFRESH_SECRET);
    
    // Get user
    const result = await query(
      'SELECT id, email, is_active FROM users WHERE id = $1',
      [decoded.userId]
    );

    if (result.rows.length === 0 || !result.rows[0].is_active) {
      return res.status(401).json({
        success: false,
        message: 'Invalid refresh token',
        code: 'INVALID_REFRESH_TOKEN'
      });
    }

    const user = result.rows[0];

    // Generate new tokens
    const tokens = generateTokens(user);

    res.json({
      success: true,
      message: 'Token refreshed successfully',
      data: { tokens }
    });
  } catch (error) {
    if (error.name === 'TokenExpiredError' || error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        success: false,
        message: 'Invalid refresh token',
        code: 'INVALID_REFRESH_TOKEN'
      });
    }

    logger.error('Token refresh error', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'Token refresh failed',
      code: 'REFRESH_ERROR'
    });
  }
});

/**
 * @route   POST /api/auth/logout
 * @desc    Logout user (blacklist token)
 * @access  Private
 */
router.post('/logout', authenticateToken, async (req, res) => {
  try {
    // Blacklist current token
    await CacheService.set(`blacklist:${req.token}`, true, 604800); // 7 days

    // Log logout
    logger.logBusiness('USER_LOGOUT', {
      userId: req.user.id,
      ip: req.ip,
      userAgent: req.get('User-Agent')
    });

    res.json({
      success: true,
      message: 'Logout successful'
    });
  } catch (error) {
    logger.error('Logout error', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'Logout failed',
      code: 'LOGOUT_ERROR'
    });
  }
});

/**
 * @route   POST /api/auth/logout-all
 * @desc    Logout from all devices
 * @access  Private
 */
router.post('/logout-all', authenticateToken, async (req, res) => {
  try {
    // Blacklist all user tokens by setting a flag
    await CacheService.set(`logout_all:${req.user.id}`, Date.now(), 604800); // 7 days

    // Log logout from all devices
    logger.logBusiness('USER_LOGOUT_ALL', {
      userId: req.user.id,
      ip: req.ip,
      userAgent: req.get('User-Agent')
    });

    res.json({
      success: true,
      message: 'Logged out from all devices'
    });
  } catch (error) {
    logger.error('Logout all error', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'Logout from all devices failed',
      code: 'LOGOUT_ALL_ERROR'
    });
  }
});

/**
 * @route   POST /api/auth/forgot-password
 * @desc    Send password reset email
 * @access  Public
 */
router.post('/forgot-password', [
  rateLimit(15 * 60 * 1000, 3), // 3 requests per 15 minutes
  body('email').isEmail().normalizeEmail()
], async (req, res) => {
  try {
    const { email } = req.body;

    // Check if user exists
    const result = await query(
      'SELECT id, first_name FROM users WHERE email = $1',
      [email]
    );

    if (result.rows.length === 0) {
      // Don't reveal if user exists or not
      return res.json({
        success: true,
        message: 'If an account exists, password reset instructions have been sent'
      });
    }

    const user = result.rows[0];
    const resetToken = uuidv4();
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

    // Store reset token
    await CacheService.set(`reset_token:${resetToken}`, {
      userId: user.id,
      email
    }, 3600); // 1 hour

    // TODO: Send password reset email
    // await emailService.sendPasswordReset(email, resetToken, user.first_name);

    logger.logBusiness('PASSWORD_RESET_REQUESTED', {
      userId: user.id,
      email,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Password reset instructions sent to your email'
    });
  } catch (error) {
    logger.error('Forgot password error', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'Password reset request failed',
      code: 'FORGOT_PASSWORD_ERROR'
    });
  }
});

/**
 * @route   POST /api/auth/reset-password
 * @desc    Reset password with token
 * @access  Public
 */
router.post('/reset-password', [
  body('token').notEmpty(),
  body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
], async (req, res) => {
  try {
    const { token, password } = req.body;

    // Verify reset token
    const resetData = await CacheService.get(`reset_token:${token}`);
    
    if (!resetData) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired reset token',
        code: 'INVALID_RESET_TOKEN'
      });
    }

    // Hash new password
    const saltRounds = parseInt(process.env.BCRYPT_ROUNDS) || 12;
    const passwordHash = await bcrypt.hash(password, saltRounds);

    // Update password
    await query(
      'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
      [passwordHash, resetData.userId]
    );

    // Delete reset token
    await CacheService.del(`reset_token:${token}`);

    // Log password reset
    logger.logBusiness('PASSWORD_RESET', {
      userId: resetData.userId,
      email: resetData.email,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Password reset successful'
    });
  } catch (error) {
    logger.error('Reset password error', { error: error.message });
    res.status(500).json({
      success: false,
      message: 'Password reset failed',
      code: 'RESET_PASSWORD_ERROR'
    });
  }
});

/**
 * Generate JWT tokens
 * @param {Object} user - User object
 * @returns {Object} Tokens object
 */
function generateTokens(user) {
  const payload = {
    userId: user.id,
    email: user.email
  };

  const accessToken = jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '7d'
  });

  const refreshToken = jwt.sign(payload, process.env.JWT_REFRESH_SECRET, {
    expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '30d'
  });

  return {
    accessToken,
    refreshToken,
    expiresIn: process.env.JWT_EXPIRES_IN || '7d'
  };
}

/**
 * Generate unique referral code
 * @returns {string} Referral code
 */
function generateReferralCode() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

/**
 * Generate unique wallet number
 * @returns {string} Wallet number
 */
function generateWalletNumber() {
  const prefix = '99'; // Ajo prefix
  const random = Math.floor(Math.random() * 100000000).toString().padStart(8, '0');
  return prefix + random;
}

/**
 * Register user device
 * @param {string} userId - User ID
 * @param {string} deviceId - Device ID
 * @param {string} deviceName - Device name
 * @param {string} deviceType - Device type
 * @param {Object} req - Express request
 */
async function registerDevice(userId, deviceId, deviceName, deviceType, req) {
  try {
    await query(
      `INSERT INTO devices (user_id, device_id, device_name, device_type, ip_address, user_agent)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id, device_id) 
       DO UPDATE SET 
         last_used_at = NOW(),
         ip_address = $5,
         user_agent = $6,
         is_active = true`,
      [userId, deviceId, deviceName, deviceType, req.ip, req.get('User-Agent')]
    );
  } catch (error) {
    logger.error('Device registration error', { error: error.message });
  }
}

module.exports = router;
