/**
 * Dashboard Component
 * Main dashboard with overview of user's financial activities
 */

import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  WalletIcon,
  UsersIcon,
  BanknotesIcon,
  ArrowTrendingUpIcon,
  CalendarIcon,
  ClockIcon,
  CheckCircleIcon,
  ExclamationCircleIcon,
  PlusCircleIcon,
  ArrowRightIcon,
} from '@heroicons/react/24/outline';
import { formatCurrency, formatDate } from '../utils/formatters';

// Import services
import { walletService } from '../services/walletService';
import { groupsService } from '../services/groupsService';

// Import components
import Card from './Card';
import LoadingSpinner from './LoadingSpinner';
import EmptyState from './EmptyState';

/**
 * Dashboard Stats Card Component
 * Displays key metrics with trend indicators
 */
const StatsCard = ({ title, value, change, changeType, icon, color = 'primary' }) => {
  const colorClasses = {
    primary: 'bg-primary-100 text-primary-600 dark:bg-primary-900 dark:text-primary-300',
    success: 'bg-success-100 text-success-600 dark:bg-success-900 dark:text-success-300',
    warning: 'bg-warning-100 text-warning-600 dark:bg-warning-900 dark:text-warning-300',
    error: 'bg-error-100 text-error-600 dark:bg-error-900 dark:text-error-300',
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
    >
      <Card className="p-6">
        <div className="flex items-center justify-between">
          <div className="flex-1">
            <p className="text-sm font-medium text-gray-600 dark:text-gray-400">{title}</p>
            <p className="mt-2 text-3xl font-bold text-gray-900 dark:text-white">
              {typeof value === 'number' ? formatCurrency(value) : value}
            </p>
            {change && (
              <div className={`mt-2 flex items-center text-sm ${
                changeType === 'positive' ? 'text-success-600' : 'text-error-600'
              }`}>
                {changeType === 'positive' ? (
                  <ArrowTrendingUpIcon className="w-4 h-4 mr-1" />
                ) : (
                  <ArrowTrendingUpIcon className="w-4 h-4 mr-1 transform rotate-180" />
                )}
                {change}
              </div>
            )}
          </div>
          <div className={`ml-4 p-3 rounded-lg ${colorClasses[color]}`}>
            {icon}
          </div>
        </div>
      </Card>
    </motion.div>
  );
};

/**
 * Recent Activity Component
 * Shows recent transactions and group activities
 */
const RecentActivity = ({ activities }) => {
  const getActivityIcon = (type) => {
    switch (type) {
      case 'contribution':
        return <BanknotesIcon className="w-5 h-5 text-success-600" />;
      case 'payout':
        return <WalletIcon className="w-5 h-5 text-primary-600" />;
      case 'transfer':
        return <ArrowRightIcon className="w-5 h-5 text-secondary-600" />;
      default:
        return <ClockIcon className="w-5 h-5 text-gray-600" />;
    }
  };

  const getActivityColor = (type) => {
    switch (type) {
      case 'contribution':
        return 'bg-success-100 text-success-800 dark:bg-success-900 dark:text-success-200';
      case 'payout':
        return 'bg-primary-100 text-primary-800 dark:bg-primary-900 dark:text-primary-200';
      case 'transfer':
        return 'bg-secondary-100 text-secondary-800 dark:bg-secondary-900 dark:text-secondary-200';
      default:
        return 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-200';
    }
  };

  return (
    <Card className="p-6">
      <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
        Recent Activity
      </h3>
      
      {activities.length === 0 ? (
        <EmptyState
          icon={<ClockIcon className="w-8 h-8 text-gray-400" />}
          title="No recent activity"
          description="Your recent transactions and group activities will appear here."
        />
      ) : (
        <div className="space-y-4">
          {activities.map((activity, index) => (
            <motion.div
              key={activity.id}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.3, delay: index * 0.1 }}
              className="flex items-center space-x-3"
            >
              <div className="flex-shrink-0">
                {getActivityIcon(activity.type)}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900 dark:text-white truncate">
                  {activity.description}
                </p>
                <div className="flex items-center mt-1 space-x-2">
                  <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${getActivityColor(activity.type)}`}>
                    {activity.type}
                  </span>
                  <span className="text-xs text-gray-500 dark:text-gray-400">
                    {formatDate(activity.createdAt, 'relative')}
                  </span>
                </div>
              </div>
              <div className="flex-shrink-0 text-right">
                <p className="text-sm font-medium text-gray-900 dark:text-white">
                  {activity.amount && formatCurrency(activity.amount)}
                </p>
              </div>
            </motion.div>
          ))}
        </div>
      )}
      
      {activities.length > 0 && (
        <div className="mt-4 pt-4 border-t border-gray-200 dark:border-dark-700">
          <button className="text-sm font-medium text-primary-600 hover:text-primary-500 dark:text-primary-400">
            View all activity →
          </button>
        </div>
      )}
    </Card>
  );
};

/**
 * Upcoming Contributions Component
 * Shows pending group contributions
 */
const UpcomingContributions = ({ contributions }) => {
  const isOverdue = (dueDate) => {
    return new Date(dueDate) < new Date();
  };

  const getDaysLeft = (dueDate) => {
    const today = new Date();
    const due = new Date(dueDate);
    const diffTime = due - today;
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays;
  };

  return (
    <Card className="p-6">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
          Upcoming Contributions
        </h3>
        <PlusCircleIcon className="w-5 h-5 text-gray-400" />
      </div>
      
      {contributions.length === 0 ? (
        <EmptyState
          icon={<CalendarIcon className="w-8 h-8 text-gray-400" />}
          title="No upcoming contributions"
          description="You don't have any pending group contributions."
        />
      ) : (
        <div className="space-y-4">
          {contributions.map((contribution, index) => {
            const overdue = isOverdue(contribution.scheduledDate);
            const daysLeft = getDaysLeft(contribution.scheduledDate);
            
            return (
              <motion.div
                key={contribution.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: index * 0.1 }}
                className={`p-4 rounded-lg border ${
                  overdue 
                    ? 'border-error-200 bg-error-50 dark:border-error-800 dark:bg-error-900/20' 
                    : 'border-gray-200 bg-gray-50 dark:border-dark-700 dark:bg-dark-800'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <div className="flex items-center space-x-2">
                      <h4 className="text-sm font-medium text-gray-900 dark:text-white">
                        {contribution.groupName}
                      </h4>
                      {overdue && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-error-100 text-error-800 dark:bg-error-900 dark:text-error-200">
                          Overdue
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
                      {formatCurrency(contribution.amount)}
                    </p>
                    <div className="flex items-center mt-2 text-xs text-gray-500 dark:text-gray-400">
                      <CalendarIcon className="w-3 h-3 mr-1" />
                      Due {formatDate(contribution.scheduledDate)}
                      {!overdue && (
                        <span className="ml-2">
                          ({daysLeft} {daysLeft === 1 ? 'day' : 'days'} left)
                        </span>
                      )}
                    </div>
                  </div>
                  <button className="btn btn-primary btn-sm">
                    Pay Now
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </Card>
  );
};

/**
 * Main Dashboard Component
 */
const Dashboard = () => {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({
    wallet: null,
    stats: null,
    recentActivity: [],
    upcomingContributions: [],
  });

  useEffect(() => {
    loadDashboardData();
  }, []);

  const loadDashboardData = async () => {
    try {
      setLoading(true);
      
      // Load wallet data
      const walletData = await walletService.getWallet();
      
      // Load dashboard stats
      const statsData = await walletService.getDashboardStats();
      
      // Load recent activity
      const activityData = await walletService.getRecentTransactions({ limit: 5 });
      
      // Load upcoming contributions
      const contributionsData = await groupsService.getUpcomingContributions();
      
      setData({
        wallet: walletData,
        stats: statsData,
        recentActivity: activityData.transactions,
        upcomingContributions: contributionsData,
      });
    } catch (error) {
      console.error('Failed to load dashboard data:', error);
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <LoadingSpinner size="lg" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
          Welcome back, {data.wallet?.user?.firstName || 'User'}!
        </h1>
        <p className="mt-1 text-sm text-gray-600 dark:text-gray-400">
          Here's an overview of your financial activities.
        </p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <StatsCard
          title="Available Balance"
          value={data.wallet?.availableBalance || 0}
          icon={<WalletIcon className="w-6 h-6" />}
          color="primary"
        />
        <StatsCard
          title="Total Contributions"
          value={data.stats?.totalContributions || 0}
          icon={<BanknotesIcon className="w-6 h-6" />}
          color="success"
        />
        <StatsCard
          title="Active Groups"
          value={data.stats?.activeGroups || 0}
          icon={<UsersIcon className="w-6 h-6" />}
          color="secondary"
        />
        <StatsCard
          title="Monthly Savings"
          value={data.stats?.monthlySavings || 0}
          change="+12% from last month"
          changeType="positive"
          icon={<ArrowTrendingUpIcon className="w-6 h-6" />}
          color="success"
        />
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Activity */}
        <div className="lg:col-span-2">
          <RecentActivity activities={data.recentActivity} />
        </div>

        {/* Upcoming Contributions */}
        <div>
          <UpcomingContributions contributions={data.upcomingContributions} />
        </div>
      </div>

      {/* Quick Actions */}
      <Card className="p-6">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
          Quick Actions
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <button className="p-4 text-center rounded-lg border border-gray-200 dark:border-dark-700 hover:bg-gray-50 dark:hover:bg-dark-800 transition-colors">
            <PlusCircleIcon className="w-8 h-8 mx-auto mb-2 text-primary-600" />
            <span className="text-sm font-medium text-gray-900 dark:text-white">
              Fund Wallet
            </span>
          </button>
          <button className="p-4 text-center rounded-lg border border-gray-200 dark:border-dark-700 hover:bg-gray-50 dark:hover:bg-dark-800 transition-colors">
            <UsersIcon className="w-8 h-8 mx-auto mb-2 text-secondary-600" />
            <span className="text-sm font-medium text-gray-900 dark:text-white">
              Create Group
            </span>
          </button>
          <button className="p-4 text-center rounded-lg border border-gray-200 dark:border-dark-700 hover:bg-gray-50 dark:hover:bg-dark-800 transition-colors">
            <BanknotesIcon className="w-8 h-8 mx-auto mb-2 text-success-600" />
            <span className="text-sm font-medium text-gray-900 dark:text-white">
              Make Contribution
            </span>
          </button>
          <button className="p-4 text-center rounded-lg border border-gray-200 dark:border-dark-700 hover:bg-gray-50 dark:hover:bg-dark-800 transition-colors">
            <ArrowRightIcon className="w-8 h-8 mx-auto mb-2 text-warning-600" />
            <span className="text-sm font-medium text-gray-900 dark:text-white">
              Transfer Funds
            </span>
          </button>
        </div>
      </Card>
    </div>
  );
};

export default Dashboard;
