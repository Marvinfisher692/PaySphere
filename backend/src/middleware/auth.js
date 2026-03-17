/**
 * Authentication Middleware
 * JWT token verification and user authentication
 */

const jwt = require('jsonwebtoken');
const { query } = require('../config/database');
const logger = require('../utils/logger');
const { CacheService } = require('../config/redis');

/**
 * Verify JWT token and authenticate user
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
const authenticateToken = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Access token required',
        code: 'TOKEN_REQUIRED'
      });
    }

    // Check if token is blacklisted (for logout functionality)
    const isBlacklisted = await CacheService.exists(`blacklist:${token}`);
    if (isBlacklisted) {
      return res.status(401).json({
        success: false,
        message: 'Token has been revoked',
        code: 'TOKEN_REVOKED'
      });
    }

    // Verify JWT token
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    
    // Get user from database or cache
    const cacheKey = `user:${decoded.userId}`;
    let user = await CacheService.get(cacheKey);
    
    if (!user) {
      const result = await query(
        'SELECT id, email, phone, first_name, last_name, is_active, email_verified, phone_verified FROM users WHERE id = $1',
        [decoded.userId]
      );
      
      if (result.rows.length === 0) {
        return res.status(401).json({
          success: false,
          message: 'User not found',
          code: 'USER_NOT_FOUND'
        });
      }
      
      user = result.rows[0];
      // Cache user for 5 minutes
      await CacheService.set(cacheKey, user, 300);
    }

    // Check if user is active
    if (!user.is_active) {
      return res.status(401).json({
        success: false,
        message: 'Account is deactivated',
        code: 'ACCOUNT_DEACTIVATED'
      });
    }

    // Attach user and token to request
    req.user = user;
    req.token = token;
    req.tokenPayload = decoded;
    
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        message: 'Token expired',
        code: 'TOKEN_EXPIRED'
      });
    }
    
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({
        success: false,
        message: 'Invalid token',
        code: 'INVALID_TOKEN'
      });
    }

    logger.error('Authentication error', { error: error.message });
    return res.status(500).json({
      success: false,
      message: 'Authentication failed',
      code: 'AUTH_ERROR'
    });
  }
};

/**
 * Optional authentication - doesn't fail if no token
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
const optionalAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
      req.user = null;
      return next();
    }

    // Try to authenticate but don't fail if it doesn't work
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const cacheKey = `user:${decoded.userId}`;
    let user = await CacheService.get(cacheKey);
    
    if (!user) {
      const result = await query(
        'SELECT id, email, phone, first_name, last_name, is_active, email_verified, phone_verified FROM users WHERE id = $1',
        [decoded.userId]
      );
      
      if (result.rows.length > 0) {
        user = result.rows[0];
        await CacheService.set(cacheKey, user, 300);
      }
    }

    req.user = user && user.is_active ? user : null;
    req.token = token;
    req.tokenPayload = decoded;
    
    next();
  } catch (error) {
    // Don't fail on optional auth
    req.user = null;
    next();
  }
};

/**
 * Check if user has required role
 * @param {Array} roles - Array of allowed roles
 * @returns {Function} Middleware function
 */
const requireRole = (roles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required',
        code: 'AUTH_REQUIRED'
      });
    }

    const userRole = req.user.role || 'user';
    
    if (!roles.includes(userRole)) {
      logger.logSecurity('Unauthorized access attempt', {
        userId: req.user.id,
        userRole,
        requiredRoles: roles,
        ip: req.ip,
        userAgent: req.get('User-Agent')
      });
      
      return res.status(403).json({
        success: false,
        message: 'Insufficient permissions',
        code: 'INSUFFICIENT_PERMISSIONS'
      });
    }

    next();
  };
};

/**
 * Check if user owns the resource or is admin
 * @param {string} resourceUserId - User ID of the resource owner
 * @returns {Function} Middleware function
 */
const requireOwnership = (resourceUserId) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required',
        code: 'AUTH_REQUIRED'
      });
    }

    const userId = typeof resourceUserId === 'function' ? resourceUserId(req) : resourceUserId;
    const userRole = req.user.role || 'user';
    
    if (req.user.id !== userId && userRole !== 'admin') {
      logger.logSecurity('Unauthorized resource access', {
        userId: req.user.id,
        resourceUserId: userId,
        ip: req.ip,
        userAgent: req.get('User-Agent')
      });
      
      return res.status(403).json({
        success: false,
        message: 'Access denied to this resource',
        code: 'ACCESS_DENIED'
      });
    }

    next();
  };
};

/**
 * Check if user has verified email
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
const requireEmailVerification = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required',
      code: 'AUTH_REQUIRED'
    });
  }

  if (!req.user.email_verified) {
    return res.status(403).json({
      success: false,
      message: 'Email verification required',
      code: 'EMAIL_NOT_VERIFIED'
    });
  }

  next();
};

/**
 * Check if user has verified phone
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
const requirePhoneVerification = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required',
      code: 'AUTH_REQUIRED'
    });
  }

  if (!req.user.phone_verified) {
    return res.status(403).json({
      success: false,
      message: 'Phone verification required',
      code: 'PHONE_NOT_VERIFIED'
    });
  }

  next();
};

/**
 * Check if user has completed KYC
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
const requireKYC = async (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({
      success: false,
      message: 'Authentication required',
      code: 'AUTH_REQUIRED'
    });
  }

  try {
    const result = await query(
      'SELECT kyc_status FROM users WHERE id = $1',
      [req.user.id]
    );

    if (result.rows.length === 0 || result.rows[0].kyc_status !== 'verified') {
      return res.status(403).json({
        success: false,
        message: 'KYC verification required',
        code: 'KYC_NOT_VERIFIED'
      });
    }

    next();
  } catch (error) {
    logger.error('KYC check error', { error: error.message });
    return res.status(500).json({
      success: false,
      message: 'KYC verification check failed',
      code: 'KYC_CHECK_ERROR'
    });
  }
};

/**
 * Rate limiting middleware using Redis
 * @param {number} windowMs - Time window in milliseconds
 * @param {number} maxRequests - Maximum requests per window
 * @returns {Function} Middleware function
 */
const rateLimit = (windowMs, maxRequests) => {
  return async (req, res, next) => {
    try {
      const key = `rate_limit:${req.ip}:${req.path}`;
      const current = await CacheService.get(key) || 0;
      
      if (current >= maxRequests) {
        return res.status(429).json({
          success: false,
          message: 'Too many requests',
          code: 'RATE_LIMIT_EXCEEDED',
          retryAfter: Math.ceil(windowMs / 1000)
        });
      }

      await CacheService.incr(key);
      await CacheService.expire(key, Math.ceil(windowMs / 1000));
      
      next();
    } catch (error) {
      logger.error('Rate limiting error', { error: error.message });
      next(); // Continue on error
    }
  };
};

module.exports = {
  authenticateToken,
  optionalAuth,
  requireRole,
  requireOwnership,
  requireEmailVerification,
  requirePhoneVerification,
  requireKYC,
  rateLimit
};
