#!/bin/bash

# Ajo Fintech Deployment Script
# Production deployment automation

set -e  # Exit on any error

# Configuration
PROJECT_NAME="ajo-fintech"
DEPLOY_ENV=${DEPLOY_ENV:-production}
BACKUP_DIR="/opt/backups"
LOG_FILE="/var/log/deploy.log"
TIMESTAMP=$(date +%Y%m%d_%H%M%S)

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Logging function
log() {
    echo -e "${BLUE}[$TIMESTAMP]${NC} $1" | tee -a $LOG_FILE
}

error() {
    echo -e "${RED}[ERROR]${NC} $1" | tee -a $LOG_FILE
    exit 1
}

warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1" | tee -a $LOG_FILE
}

success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1" | tee -a $LOG_FILE
}

# Check if running as root
check_root() {
    if [[ $EUID -eq 0 ]]; then
        error "This script should not be run as root for security reasons"
    fi
}

# Check prerequisites
check_prerequisites() {
    log "Checking prerequisites..."
    
    # Check if Docker is installed
    if ! command -v docker &> /dev/null; then
        error "Docker is not installed"
    fi
    
    # Check if Docker Compose is installed
    if ! command -v docker-compose &> /dev/null; then
        error "Docker Compose is not installed"
    fi
    
    # Check if .env file exists
    if [[ ! -f ".env" ]]; then
        error ".env file not found. Please create it from .env.example"
    fi
    
    # Check if required environment variables are set
    source .env
    
    required_vars=("DB_PASSWORD" "JWT_SECRET" "JWT_REFRESH_SECRET")
    for var in "${required_vars[@]}"; do
        if [[ -z "${!var}" ]]; then
            error "Required environment variable $var is not set"
        fi
    done
    
    success "Prerequisites check passed"
}

# Backup current deployment
backup_current() {
    log "Creating backup of current deployment..."
    
    mkdir -p $BACKUP_DIR
    
    # Backup database
    if docker ps | grep -q ajo_postgres; then
        log "Backing up database..."
        docker exec ajo_postgres pg_dump -U $DB_USER $DB_NAME > "$BACKUP_DIR/db_backup_$TIMESTAMP.sql"
        success "Database backup completed"
    fi
    
    # Backup application files
    if [[ -d "docker" ]]; then
        tar -czf "$BACKUP_DIR/app_backup_$TIMESTAMP.tar.gz" docker/
        success "Application backup completed"
    fi
    
    # Keep only last 7 days of backups
    find $BACKUP_DIR -name "*.sql" -mtime +7 -delete
    find $BACKUP_DIR -name "*.tar.gz" -mtime +7 -delete
    
    success "Backup completed"
}

# Update application code
update_code() {
    log "Updating application code..."
    
    # Pull latest code
    git pull origin main
    
    # Check if pull was successful
    if [[ $? -ne 0 ]]; then
        error "Failed to pull latest code"
    fi
    
    success "Code updated successfully"
}

# Build and deploy containers
deploy_containers() {
    log "Building and deploying containers..."
    
    cd docker
    
    # Stop existing containers
    docker-compose down
    
    # Build new images
    docker-compose build --no-cache
    
    # Start services
    docker-compose up -d
    
    # Wait for services to be healthy
    log "Waiting for services to be healthy..."
    
    # Wait for database
    timeout 60 bash -c 'until docker-compose exec postgres pg_isready -U $DB_USER -d $DB_NAME; do sleep 2; done'
    
    # Wait for backend
    timeout 60 bash -c 'until curl -f http://localhost:3001/health; do sleep 2; done'
    
    # Wait for frontend
    timeout 60 bash -c 'until curl -f http://localhost:3000; do sleep 2; done'
    
    cd ..
    
    success "Containers deployed successfully"
}

# Run database migrations
run_migrations() {
    log "Running database migrations..."
    
    cd docker
    docker-compose exec backend npm run migrate
    
    cd ..
    
    success "Database migrations completed"
}

# Health checks
health_checks() {
    log "Performing health checks..."
    
    # Check backend health
    if curl -f http://localhost:3001/health > /dev/null 2>&1; then
        success "Backend health check passed"
    else
        error "Backend health check failed"
    fi
    
    # Check frontend
    if curl -f http://localhost:3000 > /dev/null 2>&1; then
        success "Frontend health check passed"
    else
        error "Frontend health check failed"
    fi
    
    # Check database connection
    cd docker
    if docker-compose exec postgres pg_isready -U $DB_USER -d $DB_NAME > /dev/null 2>&1; then
        success "Database health check passed"
    else
        error "Database health check failed"
    fi
    cd ..
    
    # Check Redis
    if docker-compose exec redis redis-cli ping > /dev/null 2>&1; then
        success "Redis health check passed"
    else
        error "Redis health check failed"
    fi
    
    success "All health checks passed"
}

# Cleanup old images and containers
cleanup() {
    log "Cleaning up old Docker resources..."
    
    # Remove unused images
    docker image prune -f
    
    # Remove unused containers
    docker container prune -f
    
    # Remove unused volumes (with confirmation)
    read -p "Remove unused Docker volumes? (y/N): " -n 1 -r
    echo
    if [[ $REPLY =~ ^[Yy]$ ]]; then
        docker volume prune -f
    fi
    
    success "Cleanup completed"
}

# Send deployment notification
send_notification() {
    log "Sending deployment notification..."
    
    # Send Slack notification (if configured)
    if [[ -n "$SLACK_WEBHOOK_URL" ]]; then
        curl -X POST -H 'Content-type: application/json' \
            --data "{\"text\":\"🚀 Ajo Fintech deployed successfully to $DEPLOY_ENV at $(date)\"}" \
            "$SLACK_WEBHOOK_URL"
    fi
    
    # Send email notification (if configured)
    if [[ -n "$DEPLOYMENT_EMAIL" ]]; then
        echo "Ajo Fintech has been successfully deployed to $DEPLOY_ENV at $(date)" | \
            mail -s "Deployment Notification - $PROJECT_NAME" "$DEPLOYMENT_EMAIL"
    fi
    
    success "Notification sent"
}

# Rollback function
rollback() {
    log "Rolling back to previous deployment..."
    
    # Stop current containers
    cd docker
    docker-compose down
    
    # Restore database if backup exists
    if [[ -f "$BACKUP_DIR/db_backup_$TIMESTAMP.sql" ]]; then
        log "Restoring database from backup..."
        docker-compose up -d postgres
        sleep 10
        docker-compose exec postgres psql -U $DB_USER -d $DB_NAME < "$BACKUP_DIR/db_backup_$TIMESTAMP.sql"
    fi
    
    # Restart services
    docker-compose up -d
    
    cd ..
    
    success "Rollback completed"
}

# Main deployment function
main() {
    log "Starting deployment of $PROJECT_NAME to $DEPLOY_ENV environment..."
    
    # Check if rollback is requested
    if [[ "$1" == "rollback" ]]; then
        rollback
        exit 0
    fi
    
    check_root
    check_prerequisites
    backup_current
    update_code
    deploy_containers
    run_migrations
    health_checks
    cleanup
    send_notification
    
    success "Deployment completed successfully!"
    log "Deployment finished at $(date)"
}

# Handle script interruption
trap 'error "Deployment interrupted"' INT

# Run main function
main "$@"
