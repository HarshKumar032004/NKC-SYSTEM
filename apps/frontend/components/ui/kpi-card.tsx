import React from 'react';
import { Card, Metric, Text, Flex, BadgeDelta, Color } from '@tremor/react';
import { cn } from '@/lib/utils';

export interface KpiCardProps {
  title: string;
  value: string | number;
  description: string;
  trend?: {
    label: string;
    positive?: boolean;
  };
  icon: React.ElementType;
  accentColor?: string;
  tremorColor?: Color;
  onClick?: () => void;
  className?: string;
}

export function KpiCard({
  title,
  value,
  description,
  trend,
  icon: Icon,
  accentColor,
  tremorColor,
  onClick,
  className,
}: KpiCardProps) {
  const isPositive = trend?.positive !== false;

  return (
    <Card
      className={cn(
        "transition-all duration-200 relative overflow-hidden",
        onClick
          ? "cursor-pointer hover:shadow-[0_8px_24px_-8px_rgba(0,0,0,0.08)] hover:-translate-y-0.5 hover:border-slate-300"
          : "hover:shadow-[0_6px_16px_-6px_rgba(0,0,0,0.06)]",
        className
      )}
      decoration={tremorColor ? "top" : undefined}
      decorationColor={tremorColor}
      onClick={onClick}
    >
      <Flex alignItems="start" className="mb-3">
        <Text className="font-medium text-slate-500 leading-tight">{title}</Text>
        <div className={cn('h-8 w-8 rounded-lg flex items-center justify-center shrink-0', accentColor)}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </div>
      </Flex>

      <Metric className="mb-1">{value}</Metric>

      <Flex justifyContent="start" className="space-x-2 flex-wrap">
        <Text className="text-xs text-slate-500">{description}</Text>
        {trend && (
          <BadgeDelta
            deltaType={isPositive ? "moderateIncrease" : "moderateDecrease"}
            size="xs"
          >
            {trend.label}
          </BadgeDelta>
        )}
      </Flex>
    </Card>
  );
}
