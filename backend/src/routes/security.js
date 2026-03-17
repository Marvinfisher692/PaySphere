/**
 * Security Routes
 * Device management, security settings, and authentication security
 */

const express = require('express');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { query, transaction } = require('../config/database');
const { CacheService } = require('../config/redis');
const logger = require('../utils/logger');
const { authenticateToken } = require('../middleware/auth');
const { body, validationResult } = require('express-validator');

const router = express.Router();

/**
 * @route   GET /api/security/devices
 * @desc    Get user's registered devices
 * @access  Private
 */
router.get('/devices', authenticateToken, async (req, res) => {
  try {
    const devicesResult = await query(
      `SELECT id, device_id, device_name, device_type, platform, app_version,
              is_trusted, is_active, last_used_at, ip_address, created_at
       FROM devices
       WHERE user_id = $1
       ORDER BY last_used_at DESC`,
      [req.user.id]
    );

    // Get current device info
    const currentDeviceId = req.get('User-Agent') + req.ip;
    const currentDevice = devicesResult.rows.find(device => 
      device.device_id === currentDeviceId || device.is_active
    );

    res.json({
      success: true,
      data: {
        devices: devicesResult.rows,
        currentDevice: currentDevice || null,
        totalDevices: devicesResult.rows.length,
        trustedDevices: devicesResult.rows.filter(d => d.is_trusted).length
      }
    });
  } catch (error) {
    logger.error('Get devices error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch devices',
      code: 'DEVICES_FETCH_ERROR'
    });
  }
});

/**
 * @route   POST /api/security/devices/trust
 * @desc    Trust a device
 * @access  Private
 */
router.post('/devices/trust', authenticateToken, [
  body('deviceId').isUUID().withMessage('Invalid device ID'),
  body('transactionPin').isLength({ min: 4, max: 6 }).withMessage('Invalid transaction PIN')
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

    const { deviceId, transactionPin } = req.body;

    // Verify transaction PIN
    const userResult = await query(
      'SELECT transaction_pin FROM users WHERE id = $1',
      [req.user.id]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
        code: 'USER_NOT_FOUND'
      });
    }

    const isValidPin = await bcrypt.compare(transactionPin, userResult.rows[0].transaction_pin);
    if (!isValidPin) {
      logger.logSecurity('INVALID_TRANSACTION_PIN', {
        userId: req.user.id,
        deviceId,
        ip: req.ip
      });
      
      return res.status(401).json({
        success: false,
        message: 'Invalid transaction PIN',
        code: 'INVALID_PIN'
      });
    }

    // Check if device belongs to user
    const deviceResult = await query(
      'SELECT id FROM devices WHERE id = $1 AND user_id = $2',
      [deviceId, req.user.id]
    );

    if (deviceResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Device not found',
        code: 'DEVICE_NOT_FOUND'
      });
    }

    // Trust the device
    await query(
      'UPDATE devices SET is_trusted = true, updated_at = NOW() WHERE id = $1',
      [deviceId]
    );

    // Log device trust
    logger.logSecurity('DEVICE_TRUSTED', {
      userId: req.user.id,
      deviceId,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Device trusted successfully'
    });
  } catch (error) {
    logger.error('Trust device error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to trust device',
      code: 'DEVICE_TRUST_ERROR'
    });
  }
});

/**
 * @route   DELETE /api/security/devices/:deviceId
 * @desc    Remove a device
 * @access  Private
 */
router.delete('/devices/:deviceId', authenticateToken, [
  body('transactionPin').isLength({ min: 4, max: 6 }).withMessage('Invalid transaction PIN')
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

    const { deviceId } = req.params;
    const { transactionPin } = req.body;

    // Verify transaction PIN
    const userResult = await query(
      'SELECT transaction_pin FROM users WHERE id = $1',
      [req.user.id]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
        code: 'USER_NOT_FOUND'
      });
    }

    const isValidPin = await bcrypt.compare(transactionPin, userResult.rows[0].transaction_pin);
    if (!isValidPin) {
      logger.logSecurity('INVALID_TRANSACTION_PIN', {
        userId: req.user.id,
        deviceId,
        ip: req.ip
      });
      
      return res.status(401).json({
        success: false,
        message: 'Invalid transaction PIN',
        code: 'INVALID_PIN'
      });
    }

    // Check if device belongs to user
    const deviceResult = await query(
      'SELECT id, device_name FROM devices WHERE id = $1 AND user_id = $2',
      [deviceId, req.user.id]
    );

    if (deviceResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Device not found',
        code: 'DEVICE_NOT_FOUND'
      });
    }

    // Remove device
    await query(
      'DELETE FROM devices WHERE id = $1 AND user_id = $2',
      [deviceId, req.user.id]
    );

    // Log device removal
    logger.logSecurity('DEVICE_REMOVED', {
      userId: req.user.id,
      deviceId,
      deviceName: deviceResult.rows[0].device_name,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Device removed successfully'
    });
  } catch (error) {
    logger.error('Remove device error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to remove device',
      code: 'DEVICE_REMOVE_ERROR'
    });
  }
});

/**
 * @route   POST /api/security/logout-all
 * @desc    Logout from all devices
 * @access  Private
 */
router.post('/logout-all', authenticateToken, [
  body('password').isLength({ min: 8 }).withMessage('Password required')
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

    const { password } = req.body;

    // Verify password
    const userResult = await query(
      'SELECT password_hash FROM users WHERE id = $1',
      [req.user.id]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
        code: 'USER_NOT_FOUND'
      });
    }

    const isValidPassword = await bcrypt.compare(password, userResult.rows[0].password_hash);
    if (!isValidPassword) {
      logger.logSecurity('INVALID_PASSWORD_LOGOUT_ALL', {
        userId: req.user.id,
        ip: req.ip
      });
      
      return res.status(401).json({
        success: false,
        message: 'Invalid password',
        code: 'INVALID_PASSWORD'
      });
    }

    // Set logout flag for all devices
    await CacheService.set(`logout_all:${req.user.id}`, Date.now(), 604800); // 7 days

    // Deactivate all devices except current
    const currentDeviceId = req.get('User-Agent') + req.ip;
    await query(
      'UPDATE devices SET is_active = false WHERE user_id = $1 AND device_id != $2',
      [req.user.id, currentDeviceId]
    );

    // Log logout from all devices
    logger.logSecurity('LOGOUT_ALL_DEVICES', {
      userId: req.user.id,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Logged out from all devices successfully'
    });
  } catch (error) {
    logger.error('Logout all error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to logout from all devices',
      code: 'LOGOUT_ALL_ERROR'
    });
  }
});

/**
 * @route   PUT /api/security/transaction-pin
 * @desc    Update transaction PIN
 * @access  Private
 */
router.put('/transaction-pin', authenticateToken, [
  body('currentPin').isLength({ min: 4, max: 6 }).withMessage('Current PIN required'),
  body('newPin').isLength({ min: 4, max: 6 }).withMessage('New PIN must be 4-6 digits'),
  body('confirmPin').custom((value, { req }) => {
    if (value !== req.body.newPin) {
      throw new Error('PIN confirmation does not match');
    }
    return true;
  })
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

    const { currentPin, newPin } = req.body;

    // Get current PIN
    const userResult = await query(
      'SELECT transaction_pin FROM users WHERE id = $1',
      [req.user.id]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
        code: 'USER_NOT_FOUND'
      });
    }

    // Verify current PIN
    const isValidPin = await bcrypt.compare(currentPin, userResult.rows[0].transaction_pin);
    if (!isValidPin) {
      logger.logSecurity('INVALID_CURRENT_PIN', {
        userId: req.user.id,
        ip: req.ip
      });
      
      return res.status(401).json({
        success: false,
        message: 'Current PIN is incorrect',
        code: 'INVALID_CURRENT_PIN'
      });
    }

    // Hash new PIN
    const saltRounds = parseInt(process.env.BCRYPT_ROUNDS) || 12;
    const newPinHash = await bcrypt.hash(newPin, saltRounds);

    // Update PIN
    await query(
      'UPDATE users SET transaction_pin = $1, updated_at = NOW() WHERE id = $2',
      [newPinHash, req.user.id]
    );

    // Log PIN change
    logger.logSecurity('TRANSACTION_PIN_CHANGED', {
      userId: req.user.id,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Transaction PIN updated successfully'
    });
  } catch (error) {
    logger.error('Update transaction PIN error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to update transaction PIN',
      code: 'PIN_UPDATE_ERROR'
    });
  }
});

/**
 * @route   PUT /api/security/password
 * @desc    Update password
 * @access  Private
 */
router.put('/password', authenticateToken, [
  body('currentPassword').isLength({ min: 8 }).withMessage('Current password required'),
  body('newPassword').isLength({ min: 8 }).withMessage('New password must be at least 8 characters'),
  body('confirmPassword').custom((value, { req }) => {
    if (value !== req.body.newPassword) {
      throw new Error('Password confirmation does not match');
    }
    return true;
  })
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

    const { currentPassword, newPassword } = req.body;

    // Get current password
    const userResult = await query(
      'SELECT password_hash FROM users WHERE id = $1',
      [req.user.id]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
        code: 'USER_NOT_FOUND'
      });
    }

    // Verify current password
    const isValidPassword = await bcrypt.compare(currentPassword, userResult.rows[0].password_hash);
    if (!isValidPassword) {
      logger.logSecurity('INVALID_CURRENT_PASSWORD', {
        userId: req.user.id,
        ip: req.ip
      });
      
      return res.status(401).json({
        success: false,
        message: 'Current password is incorrect',
        code: 'INVALID_CURRENT_PASSWORD'
      });
    }

    // Hash new password
    const saltRounds = parseInt(process.env.BCRYPT_ROUNDS) || 12;
    const newPasswordHash = await bcrypt.hash(newPassword, saltRounds);

    // Update password
    await query(
      'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
      [newPasswordHash, req.user.id]
    );

    // Logout from all devices (except current)
    await CacheService.set(`logout_all:${req.user.id}`, Date.now(), 604800); // 7 days

    // Log password change
    logger.logSecurity('PASSWORD_CHANGED', {
      userId: req.user.id,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Password updated successfully. You will be logged out from other devices.'
    });
  } catch (error) {
    logger.error('Update password error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to update password',
      code: 'PASSWORD_UPDATE_ERROR'
    });
  }
});

/**
 * @route   POST /api/security/biometric/enable
 * @desc    Enable biometric authentication
 * @access  Private
 */
router.post('/biometric/enable', authenticateToken, [
  body('biometricData').isObject().withMessage('Biometric data required'),
  body('transactionPin').isLength({ min: 4, max: 6 }).withMessage('Transaction PIN required')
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

    const { biometricData, transactionPin } = req.body;

    // Verify transaction PIN
    const userResult = await query(
      'SELECT transaction_pin FROM users WHERE id = $1',
      [req.user.id]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
        code: 'USER_NOT_FOUND'
      });
    }

    const isValidPin = await bcrypt.compare(transactionPin, userResult.rows[0].transaction_pin);
    if (!isValidPin) {
      logger.logSecurity('INVALID_TRANSACTION_PIN_BIOMETRIC', {
        userId: req.user.id,
        ip: req.ip
      });
      
      return res.status(401).json({
        success: false,
        message: 'Invalid transaction PIN',
        code: 'INVALID_PIN'
      });
    }

    // Store biometric data (encrypted)
    await query(
      'UPDATE users SET biometric_enabled = true, updated_at = NOW() WHERE id = $1',
      [req.user.id]
    );

    // Store biometric template securely
    const biometricId = uuidv4();
    await CacheService.set(`biometric:${req.user.id}`, {
      id: biometricId,
      data: biometricData, // This should be encrypted in production
      enabled: true
    }, 86400 * 365); // 1 year

    // Log biometric enable
    logger.logSecurity('BIOMETRIC_ENABLED', {
      userId: req.user.id,
      biometricId,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Biometric authentication enabled successfully',
      data: {
        biometricId
      }
    });
  } catch (error) {
    logger.error('Enable biometric error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to enable biometric authentication',
      code: 'BIOMETRIC_ENABLE_ERROR'
    });
  }
});

/**
 * @route   POST /api/security/biometric/disable
 * @desc    Disable biometric authentication
 * @access  Private
 */
router.post('/biometric/disable', authenticateToken, [
  body('transactionPin').isLength({ min: 4, max: 6 }).withMessage('Transaction PIN required')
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

    const { transactionPin } = req.body;

    // Verify transaction PIN
    const userResult = await query(
      'SELECT transaction_pin FROM users WHERE id = $1',
      [req.user.id]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
        code: 'USER_NOT_FOUND'
      });
    }

    const isValidPin = await bcrypt.compare(transactionPin, userResult.rows[0].transaction_pin);
    if (!isValidPin) {
      logger.logSecurity('INVALID_TRANSACTION_PIN_BIOMETRIC_DISABLE', {
        userId: req.user.id,
        ip: req.ip
      });
      
      return res.status(401).json({
        success: false,
        message: 'Invalid transaction PIN',
        code: 'INVALID_PIN'
      });
    }

    // Disable biometric
    await query(
      'UPDATE users SET biometric_enabled = false, updated_at = NOW() WHERE id = $1',
      [req.user.id]
    );

    // Remove biometric data
    await CacheService.del(`biometric:${req.user.id}`);

    // Log biometric disable
    logger.logSecurity('BIOMETRIC_DISABLED', {
      userId: req.user.id,
      ip: req.ip
    });

    res.json({
      success: true,
      message: 'Biometric authentication disabled successfully'
    });
  } catch (error) {
    logger.error('Disable biometric error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to disable biometric authentication',
      code: 'BIOMETRIC_DISABLE_ERROR'
    });
  }
});

/**
 * @route   GET /api/security/activity
 * @desc    Get security activity log
 * @access  Private
 */
router.get('/activity', authenticateToken, async (req, res) => {
  try {
    const { page = 1, limit = 20, startDate, endDate } = req.query;
    const offset = (page - 1) * limit;

    let whereClause = 'user_id = $1';
    const queryParams = [req.user.id];

    if (startDate) {
      whereClause += ' AND created_at >= $2';
      queryParams.push(startDate);
    }

    if (endDate) {
      whereClause += ` AND created_at <= $${queryParams.length + 1}`;
      queryParams.push(endDate);
    }

    // Get security activities
    const activityResult = await query(
      `SELECT action, resource_type, ip_address, user_agent, created_at
       FROM audit_logs
       WHERE ${whereClause}
       ORDER BY created_at DESC
       LIMIT $${queryParams.length + 1} OFFSET $${queryParams.length + 2}`,
      [...queryParams, limit, offset]
    );

    // Get total count
    const countResult = await query(
      `SELECT COUNT(*) as total FROM audit_logs WHERE ${whereClause}`,
      queryParams
    );

    const total = parseInt(countResult.rows[0].total);
    const totalPages = Math.ceil(total / limit);

    res.json({
      success: true,
      data: {
        activities: activityResult.rows,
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
    logger.error('Get security activity error', { error: error.message, userId: req.user.id });
    res.status(500).json({
      success: false,
      message: 'Failed to fetch security activity',
      code: 'ACTIVITY_FETCH_ERROR'
    });
  }
});

module.exports = router;
