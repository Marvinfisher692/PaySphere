/**
 * Redis Configuration
 * Redis client setup for caching and session management
 */

const Redis = require('ioredis');
const logger = require('../utils/logger');

// Redis connection configuration
const redisConfig = {
  host: process.env.REDIS_HOST || 'localhost',
  port: process.env.REDIS_PORT || 6379,
  password: process.env.REDIS_PASSWORD || undefined,
  db: process.env.REDIS_DB || 0,
  retryDelayOnFailover: 100,
  maxRetriesPerRequest: 3,
  lazyConnect: true,
  keepAlive: 30000,
  family: 4,
  keyPrefix: 'ajo_fintech:',
};

// Create Redis client
const redis = new Redis(redisConfig);

// Redis event handlers
redis.on('connect', () => {
  logger.info('Redis connected successfully', {
    host: redisConfig.host,
    port: redisConfig.port,
    db: redisConfig.db
  });
});

redis.on('error', (error) => {
  logger.error('Redis connection error', { error: error.message });
});

redis.on('close', () => {
  logger.warn('Redis connection closed');
});

redis.on('reconnecting', () => {
  logger.info('Redis reconnecting...');
});

/**
 * Cache helper functions
 */
class CacheService {
  /**
   * Set a value in cache with TTL
   * @param {string} key - Cache key
   * @param {any} value - Value to cache
   * @param {number} ttl - Time to live in seconds
   * @returns {Promise} Set operation result
   */
  static async set(key, value, ttl = 3600) {
    try {
      const serializedValue = JSON.stringify(value);
      if (ttl > 0) {
        return await redis.setex(key, ttl, serializedValue);
      }
      return await redis.set(key, serializedValue);
    } catch (error) {
      logger.error('Cache set error', { key, error: error.message });
      throw error;
    }
  }

  /**
   * Get a value from cache
   * @param {string} key - Cache key
   * @returns {Promise} Cached value or null
   */
  static async get(key) {
    try {
      const value = await redis.get(key);
      return value ? JSON.parse(value) : null;
    } catch (error) {
      logger.error('Cache get error', { key, error: error.message });
      return null;
    }
  }

  /**
   * Delete a key from cache
   * @param {string} key - Cache key
   * @returns {Promise} Delete operation result
   */
  static async del(key) {
    try {
      return await redis.del(key);
    } catch (error) {
      logger.error('Cache delete error', { key, error: error.message });
      throw error;
    }
  }

  /**
   * Check if key exists in cache
   * @param {string} key - Cache key
   * @returns {Promise<boolean>} Key existence
   */
  static async exists(key) {
    try {
      const result = await redis.exists(key);
      return result === 1;
    } catch (error) {
      logger.error('Cache exists error', { key, error: error.message });
      return false;
    }
  }

  /**
   * Set TTL for existing key
   * @param {string} key - Cache key
   * @param {number} ttl - Time to live in seconds
   * @returns {Promise} TTL operation result
   */
  static async expire(key, ttl) {
    try {
      return await redis.expire(key, ttl);
    } catch (error) {
      logger.error('Cache expire error', { key, error: error.message });
      throw error;
    }
  }

  /**
   * Get remaining TTL for key
   * @param {string} key - Cache key
   * @returns {Promise<number>} Remaining TTL in seconds
   */
  static async ttl(key) {
    try {
      return await redis.ttl(key);
    } catch (error) {
      logger.error('Cache TTL error', { key, error: error.message });
      return -1;
    }
  }

  /**
   * Increment a numeric value
   * @param {string} key - Cache key
   * @param {number} increment - Increment amount
   * @returns {Promise<number>} New value
   */
  static async incr(key, increment = 1) {
    try {
      return increment > 1 ? await redis.incrby(key, increment) : await redis.incr(key);
    } catch (error) {
      logger.error('Cache increment error', { key, error: error.message });
      throw error;
    }
  }

  /**
   * Get multiple values
   * @param {Array} keys - Array of cache keys
   * @returns {Promise<Array>} Array of values
   */
  static async mget(keys) {
    try {
      const values = await redis.mget(keys);
      return values.map(value => value ? JSON.parse(value) : null);
    } catch (error) {
      logger.error('Cache mget error', { keys, error: error.message });
      throw error;
    }
  }

  /**
   * Set multiple values
   * @param {Object} keyValuePairs - Object with key-value pairs
   * @param {number} ttl - Time to live in seconds
   * @returns {Promise} Set operation result
   */
  static async mset(keyValuePairs, ttl = 3600) {
    try {
      const serializedPairs = {};
      Object.keys(keyValuePairs).forEach(key => {
        serializedPairs[key] = JSON.stringify(keyValuePairs[key]);
      });
      
      await redis.mset(serializedPairs);
      
      // Set TTL for all keys if provided
      if (ttl > 0) {
        const expirePromises = Object.keys(keyValuePairs).map(key => redis.expire(key, ttl));
        await Promise.all(expirePromises);
      }
      
      return true;
    } catch (error) {
      logger.error('Cache mset error', { error: error.message });
      throw error;
    }
  }

  /**
   * Clear all cache with app prefix
   * @returns {Promise} Clear operation result
   */
  static async clear() {
    try {
      const pattern = `${redisConfig.keyPrefix}*`;
      const keys = await redis.keys(pattern);
      if (keys.length > 0) {
        return await redis.del(...keys);
      }
      return 0;
    } catch (error) {
      logger.error('Cache clear error', { error: error.message });
      throw error;
    }
  }

  /**
   * Get Redis info
   * @returns {Promise<Object>} Redis server info
   */
  static async getInfo() {
    try {
      const info = await redis.info();
      return info;
    } catch (error) {
      logger.error('Redis info error', { error: error.message });
      throw error;
    }
  }
}

/**
 * Test Redis connection
 * @returns {Promise<boolean>} Connection status
 */
const testConnection = async () => {
  try {
    await redis.ping();
    logger.info('Redis connection test successful');
    return true;
  } catch (error) {
    logger.error('Redis connection test failed', { error: error.message });
    return false;
  }
};

/**
 * Close Redis connection
 */
const close = async () => {
  await redis.quit();
  logger.info('Redis connection closed');
};

module.exports = {
  redis,
  CacheService,
  testConnection,
  close
};
