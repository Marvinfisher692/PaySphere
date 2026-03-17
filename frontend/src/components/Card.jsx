/**
 * Card Component
 * Reusable card component with multiple variants and animations
 */

import React from 'react';
import { motion } from 'framer-motion';
import clsx from 'clsx';

/**
 * Card Component
 * A flexible card component with various styling options
 * 
 * @param {Object} props - Component props
 * @param {React.ReactNode} props.children - Card content
 * @param {string} props.className - Additional CSS classes
 * @param {string} props.variant - Card variant (default, elevated, outlined, flat)
 * @param {boolean} props.hoverable - Whether card should have hover effects
 * @param {boolean} props.clickable - Whether card should be clickable
 * @param {Function} props.onClick - Click handler
 * @param {boolean} props.padding - Whether to apply default padding
 * @param {string} props.paddingSize - Padding size (sm, md, lg, xl)
 * @param {boolean} props.animated - Whether to animate card entrance
 * @param {string} props.animationType - Type of animation (fade, slide, scale)
 * @param {number} props.animationDelay - Delay before animation starts
 */
const Card = ({
  children,
  className = '',
  variant = 'default',
  hoverable = false,
  clickable = false,
  onClick,
  padding = true,
  paddingSize = 'md',
  animated = false,
  animationType = 'fade',
  animationDelay = 0,
  ...props
}) => {
  // Variant styles
  const variants = {
    default: 'bg-white dark:bg-dark-800 rounded-xl shadow-soft border border-gray-200 dark:border-dark-700',
    elevated: 'bg-white dark:bg-dark-800 rounded-xl shadow-medium border border-gray-200 dark:border-dark-700',
    outlined: 'bg-white dark:bg-dark-800 rounded-xl border-2 border-gray-300 dark:border-dark-600',
    flat: 'bg-white dark:bg-dark-800 rounded-xl border border-gray-200 dark:border-dark-700',
  };

  // Hover styles
  const hoverStyles = {
    default: hoverable ? 'hover:shadow-medium hover:-translate-y-1' : '',
    elevated: hoverable ? 'hover:shadow-strong hover:-translate-y-1' : '',
    outlined: hoverable ? 'hover:border-primary-300 dark:hover:border-primary-600 hover:shadow-soft' : '',
    flat: hoverable ? 'hover:shadow-soft hover:-translate-y-0.5' : '',
  };

  // Clickable styles
  const clickableStyles = clickable 
    ? 'cursor-pointer active:scale-95 transition-transform duration-150' 
    : '';

  // Padding styles
  const paddingStyles = {
    none: '',
    sm: padding ? 'p-3' : '',
    md: padding ? 'p-4' : '',
    lg: padding ? 'p-6' : '',
    xl: padding ? 'p-8' : '',
  };

  // Animation variants
  const animationVariants = {
    fade: {
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      transition: { duration: 0.3, delay: animationDelay }
    },
    slide: {
      initial: { opacity: 0, y: 20 },
      animate: { opacity: 1, y: 0 },
      transition: { duration: 0.4, delay: animationDelay }
    },
    scale: {
      initial: { opacity: 0, scale: 0.95 },
      animate: { opacity: 1, scale: 1 },
      transition: { duration: 0.2, delay: animationDelay }
    },
  };

  const cardClasses = clsx(
    variants[variant],
    hoverStyles[variant],
    clickableStyles,
    paddingStyles[paddingSize],
    'transition-all duration-200 ease-in-out',
    className
  );

  const CardComponent = (
    <div
      className={cardClasses}
      onClick={onClick}
      role={clickable ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onKeyDown={(e) => {
        if (clickable && (e.key === 'Enter' || e.key === ' ')) {
          onClick?.(e);
        }
      }}
      {...props}
    >
      {children}
    </div>
  );

  // Return animated card if animation is enabled
  if (animated) {
    return (
      <motion.div
        {...animationVariants[animationType]}
        whileHover={hoverable ? { y: -2 } : {}}
        whileTap={clickable ? { scale: 0.98 } : {}}
      >
        {CardComponent}
      </motion.div>
    );
  }

  return CardComponent;
};

/**
 * Card Header Component
 * Header section of the card
 */
Card.Header = function CardHeader({ 
  children, 
  className = '', 
  divider = true,
  ...props 
}) {
  return (
    <div
      className={clsx(
        'flex items-center justify-between',
        divider && 'pb-4 border-b border-gray-200 dark:border-dark-700',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};

/**
 * Card Body Component
 * Main content section of the card
 */
Card.Body = function CardBody({ 
  children, 
  className = '', 
  ...props 
}) {
  return (
    <div
      className={clsx(
        'flex-1',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};

/**
 * Card Footer Component
 * Footer section of the card
 */
Card.Footer = function CardFooter({ 
  children, 
  className = '', 
  divider = true,
  ...props 
}) {
  return (
    <div
      className={clsx(
        'flex items-center justify-between',
        divider && 'pt-4 border-t border-gray-200 dark:border-dark-700',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};

/**
 * Card Title Component
 * Title text for the card
 */
Card.Title = function CardTitle({ 
  children, 
  className = '', 
  size = 'md',
  ...props 
}) {
  const sizeClasses = {
    sm: 'text-sm font-medium',
    md: 'text-base font-semibold',
    lg: 'text-lg font-semibold',
    xl: 'text-xl font-bold',
  };

  return (
    <h3
      className={clsx(
        'text-gray-900 dark:text-white',
        sizeClasses[size],
        className
      )}
      {...props}
    >
      {children}
    </h3>
  );
};

/**
 * Card Description Component
 * Description text for the card
 */
Card.Description = function CardDescription({ 
  children, 
  className = '', 
  ...props 
}) {
  return (
    <p
      className={clsx(
        'text-sm text-gray-600 dark:text-gray-400 mt-1',
        className
      )}
      {...props}
    >
      {children}
    </p>
  );
};

/**
 * Card Media Component
 * Media section for images or other media content
 */
Card.Media = function CardMedia({ 
  children, 
  className = '', 
  aspectRatio = 'auto',
  ...props 
}) {
  const aspectRatioClasses = {
    auto: '',
    square: 'aspect-square',
    video: 'aspect-video',
    '4/3': 'aspect-[4/3]',
    '3/2': 'aspect-[3/2]',
    '16/9': 'aspect-[16/9]',
  };

  return (
    <div
      className={clsx(
        'overflow-hidden',
        aspectRatioClasses[aspectRatio],
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};

/**
 * Card Actions Component
 * Action buttons section
 */
Card.Actions = function CardActions({ 
  children, 
  className = '', 
  align = 'right',
  ...props 
}) {
  const alignClasses = {
    left: 'justify-start',
    center: 'justify-center',
    right: 'justify-end',
    between: 'justify-between',
  };

  return (
    <div
      className={clsx(
        'flex items-center gap-2',
        alignClasses[align],
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};

/**
 * Card Badge Component
 * Badge for card status or categories
 */
Card.Badge = function CardBadge({ 
  children, 
  className = '', 
  variant = 'default',
  size = 'md',
  ...props 
}) {
  const variantClasses = {
    default: 'bg-gray-100 text-gray-800 dark:bg-gray-700 dark:text-gray-200',
    primary: 'bg-primary-100 text-primary-800 dark:bg-primary-900 dark:text-primary-200',
    secondary: 'bg-secondary-100 text-secondary-800 dark:bg-secondary-900 dark:text-secondary-200',
    success: 'bg-success-100 text-success-800 dark:bg-success-900 dark:text-success-200',
    warning: 'bg-warning-100 text-warning-800 dark:bg-warning-900 dark:text-warning-200',
    error: 'bg-error-100 text-error-800 dark:bg-error-900 dark:text-error-200',
  };

  const sizeClasses = {
    sm: 'px-2 py-0.5 text-xs',
    md: 'px-2.5 py-0.5 text-xs',
    lg: 'px-3 py-1 text-sm',
  };

  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-full font-medium',
        variantClasses[variant],
        sizeClasses[size],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
};

export default Card;
