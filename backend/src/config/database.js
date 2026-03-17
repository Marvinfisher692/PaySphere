/**
 * Database Configuration
 * PostgreSQL connection setup with connection pooling
 */

const { Pool } = require('pg');
const logger = require('../utils/logger');

// Database connection configuration
const poolConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 5432,
  database: process.env.DB_NAME || 'ajo_fintech',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'password',
  ssl: process.env.SSL === 'true' ? { rejectUnauthorized: false } : false,
  max: 20, // Maximum number of connections in pool
  idleTimeoutMillis: 30000, // How long a client is allowed to remain idle before being closed
  connectionTimeoutMillis: 2000, // How long to wait when connecting a new client
};

// Create connection pool
const pool = new Pool(poolConfig);

// Handle pool errors
pool.on('error', (err) => {
  logger.error('Unexpected error on idle client', err);
  process.exit(-1);
});

/**
 * Execute a query with parameters
 * @param {string} text - SQL query
 * @param {Array} params - Query parameters
 * @returns {Promise} Query result
 */
const query = async (text, params) => {
  const start = Date.now();
  try {
    const result = await pool.query(text, params);
    const duration = Date.now() - start;
    
    // Log slow queries (more than 1 second)
    if (duration > 1000) {
      logger.warn('Slow query detected', {
        query: text,
        duration: `${duration}ms`,
        params: params?.length || 0
      });
    }
    
    return result;
  } catch (error) {
    logger.error('Database query error', {
      query: text,
      error: error.message,
      params: params?.length || 0
    });
    throw error;
  }
};

/**
 * Execute a transaction
 * @param {Function} callback - Function that receives client and returns promise
 * @returns {Promise} Transaction result
 */
const transaction = async (callback) => {
  const client = await pool.connect();
  
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    logger.error('Transaction rolled back', { error: error.message });
    throw error;
  } finally {
    client.release();
  }
};

/**
 * Test database connection
 * @returns {Promise<boolean>} Connection status
 */
const testConnection = async () => {
  try {
    const result = await query('SELECT NOW()');
    logger.info('Database connected successfully', {
      host: poolConfig.host,
      database: poolConfig.database,
      currentTime: result.rows[0].now
    });
    return true;
  } catch (error) {
    logger.error('Database connection failed', { error: error.message });
    return false;
  }
};

/**
 * Get pool statistics
 * @returns {Object} Pool statistics
 */
const getPoolStats = () => ({
  totalCount: pool.totalCount,
  idleCount: pool.idleCount,
  waitingCount: pool.waitingCount
});

/**
 * Close database connection pool
 */
const close = async () => {
  await pool.end();
  logger.info('Database connection pool closed');
};

module.exports = {
  query,
  transaction,
  testConnection,
  getPoolStats,
  close,
  pool
};
