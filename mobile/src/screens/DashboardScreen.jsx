/**
 * Dashboard Screen Component
 * Mobile dashboard with overview of user's financial activities
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  RefreshControl,
  TouchableOpacity,
  Dimensions,
} from 'react-native';
import { 
  WalletIcon,
  UserGroupIcon,
  BanknotesIcon,
  ArrowTrendingUpIcon,
  PlusCircleIcon,
  CalendarIcon,
  ClockIcon,
  ExclamationTriangleIcon,
} from 'react-native-heroicons/outline';
import { 
  Card,
  Button,
  Chip,
  Avatar,
  Surface,
  ProgressBar,
} from 'react-native-paper';
import { LineChart, BarChart } from 'react-native-chart-kit';
import { formatCurrency } from '../utils/formatters';

// Import services
import { walletService } from '../services/walletService';
import { groupsService } from '../services/groupsService';

const { width } = Dimensions.get('window');

/**
 * Stats Card Component
 * Displays key metrics with icons
 */
const StatsCard = ({ title, value, icon, color, change, changeType }) => {
  const changeColor = changeType === 'positive' ? '#22c55e' : '#ef4444';
  
  return (
    <Card style={styles.statsCard}>
      <View style={styles.statsCardContent}>
        <View style={styles.statsInfo}>
          <Text style={styles.statsTitle}>{title}</Text>
          <Text style={styles.statsValue}>
            {typeof value === 'number' ? formatCurrency(value) : value}
          </Text>
          {change && (
            <View style={styles.statsChange}>
              <Text style={[styles.statsChangeText, { color: changeColor }]}>
                {change}
              </Text>
            </View>
          )}
        </View>
        <View style={[styles.statsIcon, { backgroundColor: color + '20' }]}>
          {icon}
        </View>
      </View>
    </Card>
  );
};

/**
 * Quick Action Component
 * Quick action buttons for common tasks
 */
const QuickAction = ({ icon, title, onPress, color }) => {
  return (
    <TouchableOpacity style={styles.quickAction} onPress={onPress}>
      <Surface style={[styles.quickActionIcon, { backgroundColor: color + '20' }]}>
        {icon}
      </Surface>
      <Text style={styles.quickActionTitle}>{title}</Text>
    </TouchableOpacity>
  );
};

/**
 * Recent Transaction Component
 * Displays recent transaction item
 */
const RecentTransaction = ({ transaction }) => {
  const getTransactionIcon = (type) => {
    switch (type) {
      case 'credit':
        return <BanknotesIcon size={20} color="#22c55e" />;
      case 'debit':
        return <BanknotesIcon size={20} color="#ef4444" />;
      case 'transfer':
        return <ArrowTrendingUpIcon size={20} color="#3b82f6" />;
      default:
        return <ClockIcon size={20} color="#6b7280" />;
    }
  };

  const getTransactionColor = (type) => {
    switch (type) {
      case 'credit':
        return '#22c55e';
      case 'debit':
        return '#ef4444';
      case 'transfer':
        return '#3b82f6';
      default:
        return '#6b7280';
    }
  };

  return (
    <View style={styles.transactionItem}>
      <View style={styles.transactionIcon}>
        {getTransactionIcon(transaction.type)}
      </View>
      <View style={styles.transactionInfo}>
        <Text style={styles.transactionTitle}>{transaction.description}</Text>
        <Text style={styles.transactionDate}>{transaction.date}</Text>
      </View>
      <View style={styles.transactionAmount}>
        <Text style={[
          styles.transactionAmountText,
          { color: getTransactionColor(transaction.type) }
        ]}>
          {transaction.amount && formatCurrency(transaction.amount)}
        </Text>
      </View>
    </View>
  );
};

/**
 * Upcoming Contribution Component
 * Displays upcoming group contribution
 */
const UpcomingContribution = ({ contribution }) => {
  const isOverdue = new Date(contribution.dueDate) < new Date();
  const daysLeft = Math.ceil((new Date(contribution.dueDate) - new Date()) / (1000 * 60 * 60 * 24));
  
  return (
    <Card style={[
      styles.contributionCard,
      isOverdue && styles.overdueCard
    ]}>
      <View style={styles.contributionHeader}>
        <View style={styles.contributionInfo}>
          <Text style={styles.contributionTitle}>{contribution.groupName}</Text>
          <Text style={styles.contributionAmount}>
            {formatCurrency(contribution.amount)}
          </Text>
        </View>
        {isOverdue && (
          <Chip icon={() => <ExclamationTriangleIcon size={16} color="#ef4444" />}>
            Overdue
          </Chip>
        )}
      </View>
      <View style={styles.contributionFooter}>
        <View style={styles.contributionDate}>
          <CalendarIcon size={14} color="#6b7280" />
          <Text style={styles.contributionDateText}>
            Due {contribution.dueDate}
          </Text>
          {!isOverdue && (
            <Text style={styles.contributionDaysLeft}>
              ({daysLeft} days left)
            </Text>
          )}
        </View>
        <Button 
          mode="contained" 
          compact 
          onPress={() => {/* Handle payment */}}
          style={styles.payButton}
        >
          Pay Now
        </Button>
      </View>
    </Card>
  );
};

/**
 * Chart Component
 * Displays savings chart
 */
const SavingsChart = ({ data }) => {
  const chartConfig = {
    backgroundColor: '#ffffff',
    backgroundGradientFrom: '#ffffff',
    backgroundGradientTo: '#ffffff',
    decimalPlaces: 0,
    color: (opacity = 1) => `rgba(59, 130, 246, ${opacity})`,
    labelColor: (opacity = 1) => `rgba(107, 114, 128, ${opacity})`,
    style: {
      borderRadius: 16,
    },
    propsForDots: {
      r: '6',
      strokeWidth: '2',
      stroke: '#3b82f6',
    },
  };

  return (
    <Card style={styles.chartCard}>
      <Text style={styles.chartTitle}>Savings Trend</Text>
      <LineChart
        data={data}
        width={width - 40}
        height={200}
        chartConfig={chartConfig}
        bezier
        style={styles.chart}
      />
    </Card>
  );
};

/**
 * Main Dashboard Screen Component
 */
const DashboardScreen = ({ navigation, theme }) => {
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState({
    wallet: null,
    stats: null,
    recentTransactions: [],
    upcomingContributions: [],
    chartData: null,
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
      
      // Load recent transactions
      const transactionsData = await walletService.getRecentTransactions({ limit: 5 });
      
      // Load upcoming contributions
      const contributionsData = await groupsService.getUpcomingContributions();
      
      // Load chart data
      const chartData = await walletService.getSavingsChart();
      
      setData({
        wallet: walletData,
        stats: statsData,
        recentTransactions: transactionsData.transactions,
        upcomingContributions: contributionsData,
        chartData,
      });
    } catch (error) {
      console.error('Failed to load dashboard data:', error);
    } finally {
      setLoading(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadDashboardData();
    setRefreshing(false);
  };

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
        <View style={styles.loadingContainer}>
          {/* Loading indicator */}
        </View>
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }
    >
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={[styles.greeting, { color: theme.colors.onSurface }]}>
            Welcome back,
          </Text>
          <Text style={[styles.userName, { color: theme.colors.onSurface }]}>
            {data.wallet?.user?.firstName || 'User'}!
          </Text>
        </View>
        <Avatar.Text 
          size={50} 
          label={data.wallet?.user?.firstName?.charAt(0) || 'U'} 
        />
      </View>

      {/* Stats Grid */}
      <View style={styles.statsGrid}>
        <StatsCard
          title="Available Balance"
          value={data.wallet?.availableBalance || 0}
          icon={<WalletIcon size={24} color="#3b82f6" />}
          color="#3b82f6"
        />
        <StatsCard
          title="Total Contributions"
          value={data.stats?.totalContributions || 0}
          icon={<BanknotesIcon size={24} color="#22c55e" />}
          color="#22c55e"
        />
        <StatsCard
          title="Active Groups"
          value={data.stats?.activeGroups || 0}
          icon={<UserGroupIcon size={24} color="#8b5cf6" />}
          color="#8b5cf6"
        />
        <StatsCard
          title="Monthly Savings"
          value={data.stats?.monthlySavings || 0}
          change="+12% from last month"
          changeType="positive"
          icon={<ArrowTrendingUpIcon size={24} color="#22c55e" />}
          color="#22c55e"
        />
      </View>

      {/* Quick Actions */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: theme.colors.onSurface }]}>
          Quick Actions
        </Text>
        <View style={styles.quickActions}>
          <QuickAction
            icon={<PlusCircleIcon size={24} color="#3b82f6" />}
            title="Fund Wallet"
            onPress={() => navigation.navigate('FundWallet')}
            color="#3b82f6"
          />
          <QuickAction
            icon={<UserGroupIcon size={24} color="#8b5cf6" />}
            title="Create Group"
            onPress={() => navigation.navigate('CreateGroup')}
            color="#8b5cf6"
          />
          <QuickAction
            icon={<BanknotesIcon size={24} color="#22c55e" />}
            title="Contribute"
            onPress={() => navigation.navigate('Contribute')}
            color="#22c55e"
          />
          <QuickAction
            icon={<ArrowTrendingUpIcon size={24} color="#f59e0b" />}
            title="Transfer"
            onPress={() => navigation.navigate('Transfer')}
            color="#f59e0b"
          />
        </View>
      </View>

      {/* Savings Chart */}
      {data.chartData && (
        <View style={styles.section}>
          <SavingsChart data={data.chartData} />
        </View>
      )}

      {/* Upcoming Contributions */}
      {data.upcomingContributions.length > 0 && (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: theme.colors.onSurface }]}>
            Upcoming Contributions
          </Text>
          {data.upcomingContributions.slice(0, 3).map((contribution) => (
            <UpcomingContribution
              key={contribution.id}
              contribution={contribution}
            />
          ))}
        </View>
      )}

      {/* Recent Transactions */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: theme.colors.onSurface }]}>
            Recent Activity
          </Text>
          <TouchableOpacity onPress={() => navigation.navigate('Transactions')}>
            <Text style={[styles.seeAll, { color: theme.colors.primary }]}>
              See All
            </Text>
          </TouchableOpacity>
        </View>
        <Card style={styles.transactionsCard}>
          {data.recentTransactions.map((transaction) => (
            <RecentTransaction
              key={transaction.id}
              transaction={transaction}
            />
          ))}
        </Card>
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    paddingBottom: 10,
  },
  greeting: {
    fontSize: 16,
    fontWeight: '400',
  },
  userName: {
    fontSize: 24,
    fontWeight: '700',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 20,
    paddingTop: 10,
    gap: 12,
  },
  statsCard: {
    width: (width - 52) / 2, // Two columns with gap
    padding: 16,
  },
  statsCardContent: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  statsInfo: {
    flex: 1,
  },
  statsTitle: {
    fontSize: 14,
    color: '#6b7280',
    marginBottom: 4,
  },
  statsValue: {
    fontSize: 20,
    fontWeight: '700',
    color: '#1f2937',
    marginBottom: 4,
  },
  statsChange: {
    marginTop: 2,
  },
  statsChangeText: {
    fontSize: 12,
    fontWeight: '500',
  },
  statsIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  section: {
    padding: 20,
    paddingTop: 10,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 16,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  seeAll: {
    fontSize: 14,
    fontWeight: '500',
  },
  quickActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  quickAction: {
    alignItems: 'center',
    flex: 1,
  },
  quickActionIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  quickActionTitle: {
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'center',
    color: '#6b7280',
  },
  chartCard: {
    padding: 16,
  },
  chartTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 16,
    color: '#1f2937',
  },
  chart: {
    marginVertical: 8,
    borderRadius: 16,
  },
  contributionCard: {
    marginBottom: 12,
    padding: 16,
  },
  overdueCard: {
    backgroundColor: '#fef2f2',
    borderColor: '#fecaca',
  },
  contributionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  contributionInfo: {
    flex: 1,
  },
  contributionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#1f2937',
    marginBottom: 4,
  },
  contributionAmount: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1f2937',
  },
  contributionFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  contributionDate: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  contributionDateText: {
    fontSize: 14,
    color: '#6b7280',
    marginLeft: 4,
  },
  contributionDaysLeft: {
    fontSize: 12,
    color: '#6b7280',
    marginLeft: 8,
  },
  payButton: {
    marginLeft: 12,
  },
  transactionsCard: {
    padding: 0,
  },
  transactionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#f3f4f6',
  },
  transactionIcon: {
    marginRight: 12,
  },
  transactionInfo: {
    flex: 1,
  },
  transactionTitle: {
    fontSize: 14,
    fontWeight: '500',
    color: '#1f2937',
    marginBottom: 2,
  },
  transactionDate: {
    fontSize: 12,
    color: '#6b7280',
  },
  transactionAmount: {
    alignItems: 'flex-end',
  },
  transactionAmountText: {
    fontSize: 14,
    fontWeight: '600',
  },
});

export default DashboardScreen;
