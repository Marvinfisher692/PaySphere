-- Ajo Fintech Database Schema
-- Comprehensive relational database for group savings, wallet management, and financial services

-- Users table: Core user information and authentication
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL,
    phone VARCHAR(20) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    transaction_pin VARCHAR(255),
    first_name VARCHAR(100) NOT NULL,
    last_name VARCHAR(100) NOT NULL,
    avatar_url VARCHAR(500),
    date_of_birth DATE,
    kyc_status VARCHAR(20) DEFAULT 'pending', -- pending, verified, rejected
    kyc_documents JSONB, -- Store KYC document URLs and metadata
    is_active BOOLEAN DEFAULT true,
    email_verified BOOLEAN DEFAULT false,
    phone_verified BOOLEAN DEFAULT false,
    biometric_enabled BOOLEAN DEFAULT false,
    theme_preference VARCHAR(20) DEFAULT 'light', -- light, dark, color themes
    language_preference VARCHAR(10) DEFAULT 'en',
    timezone VARCHAR(50) DEFAULT 'UTC',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    last_login_at TIMESTAMP WITH TIME ZONE,
    
    -- Indexes for performance
    INDEX idx_users_email (email),
    INDEX idx_users_phone (phone),
    INDEX idx_users_kyc_status (kyc_status),
    INDEX idx_users_created_at (created_at)
);

-- Wallets table: User wallet information and balances
CREATE TABLE wallets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    wallet_number VARCHAR(16) UNIQUE NOT NULL, -- Unique wallet identifier
    available_balance DECIMAL(15,2) DEFAULT 0.00, -- Available for withdrawal
    ledger_balance DECIMAL(15,2) DEFAULT 0.00, -- Total balance including pending
    frozen_balance DECIMAL(15,2) DEFAULT 0.00, -- Locked funds (contributions, disputes)
    currency VARCHAR(3) DEFAULT 'NGN', -- ISO currency codes
    is_active BOOLEAN DEFAULT true,
    daily_limit DECIMAL(15,2) DEFAULT 1000000.00, -- Daily transaction limit
    monthly_limit DECIMAL(15,2) DEFAULT 10000000.00, -- Monthly transaction limit
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    -- Indexes
    INDEX idx_wallets_user_id (user_id),
    INDEX idx_wallets_wallet_number (wallet_number)
);

-- Devices table: User device tracking for security
CREATE TABLE devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    device_id VARCHAR(255) NOT NULL, -- Unique device identifier
    device_name VARCHAR(100) NOT NULL, -- User-friendly device name
    device_type VARCHAR(50) NOT NULL, -- mobile, tablet, desktop, web
    platform VARCHAR(50), -- iOS, Android, Windows, macOS, Linux
    app_version VARCHAR(50), -- App version for mobile devices
    push_token VARCHAR(500), -- For push notifications
    is_trusted BOOLEAN DEFAULT false, -- User can mark devices as trusted
    is_active BOOLEAN DEFAULT true,
    last_used_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    ip_address INET,
    user_agent TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    -- Unique constraint: one user can have multiple devices but same device_id
    UNIQUE(user_id, device_id),
    INDEX idx_devices_user_id (user_id),
    INDEX idx_devices_device_id (device_id),
    INDEX idx_devices_is_active (is_active)
);

-- Transactions table: All financial transactions
CREATE TABLE transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reference_number VARCHAR(50) UNIQUE NOT NULL, -- Unique transaction reference
    wallet_id UUID NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
    transaction_type VARCHAR(50) NOT NULL, -- credit, debit, transfer, contribution, payout
    category VARCHAR(50) NOT NULL, -- savings, group_transfer, withdrawal, deposit, fee
    amount DECIMAL(15,2) NOT NULL,
    description TEXT,
    status VARCHAR(20) DEFAULT 'pending', -- pending, completed, failed, reversed
    metadata JSONB, -- Additional transaction data
    external_reference VARCHAR(100), -- External payment gateway reference
    gateway_response JSONB, -- Payment gateway response data
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    completed_at TIMESTAMP WITH TIME ZONE,
    
    -- Indexes
    INDEX idx_transactions_wallet_id (wallet_id),
    INDEX idx_transactions_reference (reference_number),
    INDEX idx_transactions_type (transaction_type),
    INDEX idx_transactions_status (status),
    INDEX idx_transactions_created_at (created_at),
    INDEX idx_transactions_category (category)
);

-- Groups table: Ajo/Esusu group savings information
CREATE TABLE groups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(200) NOT NULL,
    description TEXT,
    creator_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    group_type VARCHAR(50) NOT NULL, -- rotating_savings, fixed_deposit, investment
    contribution_amount DECIMAL(15,2) NOT NULL,
    contribution_frequency VARCHAR(20) NOT NULL, -- daily, weekly, monthly, quarterly
    contribution_day INTEGER, -- Day of week/month for contributions
    max_members INTEGER NOT NULL DEFAULT 10,
    current_members INTEGER DEFAULT 0,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    payout_order VARCHAR(20) DEFAULT 'rotating', -- rotating, random, bid, custom
    management_fee_rate DECIMAL(5,4) DEFAULT 0.0200, -- 2% management fee
    late_fee_rate DECIMAL(5,4) DEFAULT 0.0100, -- 1% late fee
    status VARCHAR(20) DEFAULT 'active', -- active, completed, suspended, dissolved
    is_private BOOLEAN DEFAULT false, -- Private groups require invitation
    join_code VARCHAR(10) UNIQUE, -- For public groups
    group_settings JSONB, -- Additional group configuration
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    -- Indexes
    INDEX idx_groups_creator_id (creator_id),
    INDEX idx_groups_status (status),
    INDEX idx_groups_join_code (join_code),
    INDEX idx_groups_start_date (start_date),
    INDEX idx_groups_end_date (end_date)
);

-- Group_members table: Membership information for group participants
CREATE TABLE group_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role VARCHAR(20) DEFAULT 'member', -- admin, member
    payout_position INTEGER, -- Position in payout queue for rotating groups
    is_active BOOLEAN DEFAULT true,
    joined_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    left_at TIMESTAMP WITH TIME ZONE,
    payout_date DATE, -- When this member receives their payout
    total_contributions DECIMAL(15,2) DEFAULT 0.00,
    total_received DECIMAL(15,2) DEFAULT 0.00,
    pending_contributions DECIMAL(15,2) DEFAULT 0.00,
    notes TEXT,
    
    -- Unique constraint: user can only join a group once
    UNIQUE(group_id, user_id),
    INDEX idx_group_members_group_id (group_id),
    INDEX idx_group_members_user_id (user_id),
    INDEX idx_group_members_payout_position (payout_position),
    INDEX idx_group_members_is_active (is_active)
);

-- Contributions table: Individual contribution records
CREATE TABLE contributions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    member_id UUID NOT NULL REFERENCES group_members(id) ON DELETE CASCADE,
    transaction_id UUID REFERENCES transactions(id) ON DELETE SET NULL,
    contribution_amount DECIMAL(15,2) NOT NULL,
    scheduled_date DATE NOT NULL,
    paid_date TIMESTAMP WITH TIME ZONE,
    status VARCHAR(20) DEFAULT 'pending', -- pending, paid, late, missed, partial
    late_fee_amount DECIMAL(15,2) DEFAULT 0.00,
    penalty_amount DECIMAL(15,2) DEFAULT 0.00,
    payment_method VARCHAR(50), -- wallet, bank_transfer, card
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    -- Indexes
    INDEX idx_contributions_group_id (group_id),
    INDEX idx_contributions_member_id (member_id),
    INDEX idx_contributions_transaction_id (transaction_id),
    INDEX idx_contributions_scheduled_date (scheduled_date),
    INDEX idx_contributions_status (status)
);

-- Payout_schedule table: Group payout management
CREATE TABLE payout_schedule (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    member_id UUID NOT NULL REFERENCES group_members(id) ON DELETE CASCADE,
    payout_amount DECIMAL(15,2) NOT NULL,
    scheduled_date DATE NOT NULL,
    actual_payout_date TIMESTAMP WITH TIME ZONE,
    status VARCHAR(20) DEFAULT 'scheduled', -- scheduled, processing, completed, failed
    transaction_id UUID REFERENCES transactions(id) ON DELETE SET NULL,
    early_payout BOOLEAN DEFAULT false, -- If payout was processed early
    early_payout_fee DECIMAL(15,2) DEFAULT 0.00,
    processing_fee DECIMAL(15,2) DEFAULT 0.00,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    -- Indexes
    INDEX idx_payout_schedule_group_id (group_id),
    INDEX idx_payout_schedule_member_id (member_id),
    INDEX idx_payout_schedule_scheduled_date (scheduled_date),
    INDEX idx_payout_schedule_status (status)
);

-- Personal_savings table: Individual savings plans
CREATE TABLE personal_savings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(200) NOT NULL,
    description TEXT,
    savings_type VARCHAR(50) NOT NULL, -- flexible, locked, target, daily_micro, round_up
    target_amount DECIMAL(15,2),
    current_balance DECIMAL(15,2) DEFAULT 0.00,
    interest_rate DECIMAL(5,4) DEFAULT 0.0000, -- Annual interest rate
    auto_contribution BOOLEAN DEFAULT false,
    contribution_amount DECIMAL(15,2),
    contribution_frequency VARCHAR(20), -- daily, weekly, monthly
    next_contribution_date DATE,
    maturity_date DATE,
    is_active BOOLEAN DEFAULT true,
    settings JSONB, -- Type-specific settings
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    -- Indexes
    INDEX idx_personal_savings_user_id (user_id),
    INDEX idx_personal_savings_type (savings_type),
    INDEX idx_personal_savings_is_active (is_active),
    INDEX idx_personal_savings_maturity_date (maturity_date)
);

-- Referrals table: User referral system
CREATE TABLE referrals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    referrer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    referred_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    referral_code VARCHAR(10) UNIQUE NOT NULL,
    status VARCHAR(20) DEFAULT 'pending', -- pending, completed, expired
    reward_amount DECIMAL(15,2) DEFAULT 0.00,
    reward_transaction_id UUID REFERENCES transactions(id) ON DELETE SET NULL,
    completed_at TIMESTAMP WITH TIME ZONE,
    expires_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    -- Indexes
    INDEX idx_referrals_referrer_id (referrer_id),
    INDEX idx_referrals_referred_user_id (referred_user_id),
    INDEX idx_referrals_referral_code (referral_code),
    INDEX idx_referrals_status (status)
);

-- Support_tickets table: Customer support system
CREATE TABLE support_tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ticket_number VARCHAR(20) UNIQUE NOT NULL,
    subject VARCHAR(200) NOT NULL,
    description TEXT NOT NULL,
    category VARCHAR(50) NOT NULL, -- account, transaction, group, technical, billing
    priority VARCHAR(20) DEFAULT 'medium', -- low, medium, high, urgent
    status VARCHAR(20) DEFAULT 'open', -- open, in_progress, resolved, closed
    assigned_agent_id UUID REFERENCES users(id) ON DELETE SET NULL,
    resolution TEXT,
    user_rating INTEGER, -- 1-5 rating for support quality
    feedback TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    resolved_at TIMESTAMP WITH TIME ZONE,
    
    -- Indexes
    INDEX idx_support_tickets_user_id (user_id),
    INDEX idx_support_tickets_status (status),
    INDEX idx_support_tickets_category (category),
    INDEX idx_support_tickets_assigned_agent (assigned_agent_id),
    INDEX idx_support_tickets_created_at (created_at)
);

-- Ticket_messages table: Support ticket conversation history
CREATE TABLE ticket_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id UUID NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
    sender_id UUID REFERENCES users(id) ON DELETE SET NULL, -- Can be null for system messages
    sender_type VARCHAR(20) NOT NULL, -- user, agent, system
    message TEXT NOT NULL,
    attachments JSONB, -- Array of file URLs and metadata
    is_internal BOOLEAN DEFAULT false, -- Internal notes visible only to agents
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    -- Indexes
    INDEX idx_ticket_messages_ticket_id (ticket_id),
    INDEX idx_ticket_messages_sender_id (sender_id),
    INDEX idx_ticket_messages_created_at (created_at)
);

-- Statements table: User financial statements
CREATE TABLE statements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    statement_type VARCHAR(50) NOT NULL, -- wallet, contributions, group_report, tax
    period_start DATE NOT NULL,
    period_end DATE NOT NULL,
    statement_data JSONB NOT NULL, -- Structured statement data
    file_url VARCHAR(500), -- URL to generated PDF/Excel file
    file_format VARCHAR(10), -- pdf, excel
    generated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    downloaded_at TIMESTAMP WITH TIME ZONE,
    
    -- Indexes
    INDEX idx_statements_user_id (user_id),
    INDEX idx_statements_type (statement_type),
    INDEX idx_statements_period (period_start, period_end)
);

-- Admin_earnings table: Group creator earnings tracking
CREATE TABLE admin_earnings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    earning_type VARCHAR(50) NOT NULL, -- management_fee, late_fee, processing_fee
    amount DECIMAL(15,2) NOT NULL,
    rate DECIMAL(5,4), -- Percentage rate used for calculation
    transaction_id UUID REFERENCES transactions(id) ON DELETE SET NULL,
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    -- Indexes
    INDEX idx_admin_earnings_admin_id (admin_id),
    INDEX idx_admin_earnings_group_id (group_id),
    INDEX idx_admin_earnings_type (earning_type),
    INDEX idx_admin_earnings_created_at (created_at)
);

-- Audit_logs table: System audit trail for security and compliance
CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    action VARCHAR(100) NOT NULL, -- login, logout, create_group, make_contribution, etc.
    resource_type VARCHAR(50), -- user, group, wallet, transaction, etc.
    resource_id UUID,
    old_values JSONB,
    new_values JSONB,
    ip_address INET,
    user_agent TEXT,
    device_id VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    
    -- Indexes
    INDEX idx_audit_logs_user_id (user_id),
    INDEX idx_audit_logs_action (action),
    INDEX idx_audit_logs_resource_type (resource_type),
    INDEX idx_audit_logs_created_at (created_at),
    INDEX idx_audit_logs_ip_address (ip_address)
);

-- Create trigger function for updating updated_at timestamps
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = CURRENT_TIMESTAMP;
    RETURN NEW;
END;
$$ language 'plpgsql';

-- Add updated_at triggers to relevant tables
CREATE TRIGGER update_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_wallets_updated_at BEFORE UPDATE ON wallets FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_devices_updated_at BEFORE UPDATE ON devices FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_transactions_updated_at BEFORE UPDATE ON transactions FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_groups_updated_at BEFORE UPDATE ON groups FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_group_members_updated_at BEFORE UPDATE ON group_members FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_contributions_updated_at BEFORE UPDATE ON contributions FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_payout_schedule_updated_at BEFORE UPDATE ON payout_schedule FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_personal_savings_updated_at BEFORE UPDATE ON personal_savings FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_referrals_updated_at BEFORE UPDATE ON referrals FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
CREATE TRIGGER update_support_tickets_updated_at BEFORE UPDATE ON support_tickets FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Views for common queries

-- User wallet summary view
CREATE VIEW user_wallet_summary AS
SELECT 
    u.id as user_id,
    u.first_name,
    u.last_name,
    u.email,
    w.wallet_number,
    w.available_balance,
    w.ledger_balance,
    w.frozen_balance,
    w.currency,
    w.created_at as wallet_created_at
FROM users u
JOIN wallets w ON u.id = w.user_id
WHERE u.is_active = true AND w.is_active = true;

-- Group member details view
CREATE VIEW group_member_details AS
SELECT 
    g.id as group_id,
    g.name as group_name,
    g.contribution_amount,
    g.contribution_frequency,
    gm.user_id,
    u.first_name,
    u.last_name,
    u.email,
    gm.role,
    gm.payout_position,
    gm.joined_at,
    gm.total_contributions,
    gm.total_received,
    gm.pending_contributions
FROM groups g
JOIN group_members gm ON g.id = gm.group_id
JOIN users u ON gm.user_id = u.id
WHERE gm.is_active = true AND g.status = 'active';

-- Contribution summary view
CREATE VIEW contribution_summary AS
SELECT 
    g.id as group_id,
    g.name as group_name,
    COUNT(c.id) as total_contributions,
    SUM(CASE WHEN c.status = 'paid' THEN c.contribution_amount ELSE 0 END) as total_paid,
    SUM(CASE WHEN c.status = 'pending' THEN c.contribution_amount ELSE 0 END) as total_pending,
    SUM(CASE WHEN c.status = 'late' THEN c.late_fee_amount ELSE 0 END) as total_late_fees,
    COUNT(CASE WHEN c.status = 'missed' THEN 1 END) as missed_contributions
FROM groups g
LEFT JOIN contributions c ON g.id = c.group_id
GROUP BY g.id, g.name;

-- Add comments explaining table relationships and business logic
COMMENT ON TABLE users IS 'Core user table storing authentication, profile, and preference data. One user can have one wallet, multiple devices, and participate in multiple groups.';
COMMENT ON TABLE wallets IS 'Financial wallet for each user. Stores balance information and transaction limits. One-to-one relationship with users table.';
COMMENT ON TABLE devices IS 'Security device tracking for each user. Multiple devices allowed per user for multi-device support. Essential for fraud detection and session management.';
COMMENT ON TABLE transactions IS 'Central transaction log for all financial activities. Links to wallets and records all money movements including contributions, payouts, and fees.';
COMMENT ON TABLE groups IS 'Ajo/Esusu group savings configuration. Created by users (admins) who earn management fees. Groups can have different contribution schedules and payout methods.';
COMMENT ON TABLE group_members IS 'Many-to-many relationship between users and groups. Tracks membership status, payout position, and contribution totals for rotating savings groups.';
COMMENT ON TABLE contributions IS 'Individual contribution records for group members. Links to transactions for payment tracking and includes late fees and penalties.';
COMMENT ON TABLE payout_schedule IS 'Manages when each group member receives their payout. Critical for rotating savings groups to ensure fair distribution.';
COMMENT ON TABLE personal_savings IS 'Individual savings plans separate from group savings. Supports multiple savings types with different rules and interest rates.';
COMMENT ON TABLE referrals IS 'Referral tracking system. Users earn rewards when referred users complete their first contribution. Includes expiration and status tracking.';
COMMENT ON TABLE support_tickets IS 'Customer support ticketing system. Tracks issues from creation to resolution with agent assignment and user feedback.';
COMMENT ON TABLE statements IS 'Generated financial statements for users. Supports multiple formats (PDF, Excel) and statement types for compliance and user transparency.';
COMMENT ON TABLE admin_earnings IS 'Tracks earnings for group creators from management fees, late fees, and other group-related revenue.';
COMMENT ON TABLE audit_logs IS 'System audit trail for security, compliance, and debugging. Records all significant user actions and system changes.';

-- Business logic comments for critical operations
COMMENT ON COLUMN groups.management_fee_rate IS 'Percentage fee charged to group members. Example: 0.0200 = 2%. This is how group creators earn revenue.';
COMMENT ON COLUMN groups.late_fee_rate IS 'Penalty fee for late contributions. Example: 0.0100 = 1%. Encourages timely payments and compensates for administrative overhead.';
COMMENT ON COLUMN wallets.frozen_balance IS 'Amount temporarily locked for pending contributions, disputes, or security holds. Not available for withdrawal until cleared.';
COMMENT ON COLUMN group_members.payout_position IS 'Determines order of payout in rotating groups. Position 1 receives first payout, position 2 receives second, etc.';
COMMENT ON COLUMN contributions.status IS 'Tracks contribution lifecycle: pending (scheduled), paid (completed), late (after due date), missed (not paid), partial (incomplete payment).';
COMMENT ON COLUMN payout_schedule.early_payout IS 'When true, member receives payout before scheduled date. Only scheduled contribution amount is locked, not full payout amount.';
COMMENT ON COLUMN referrals.status IS 'pending (referred but not completed), completed (referred user made first contribution), expired (referral period ended).';
COMMENT ON COLUMN support_tickets.priority IS 'Determines response time: urgent (1 hour), high (4 hours), medium (24 hours), low (48 hours).';
