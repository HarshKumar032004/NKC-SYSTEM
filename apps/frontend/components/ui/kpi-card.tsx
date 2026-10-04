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
        "relative overflow-hidden transition-[transform,box-shadow,border-color] duration-200",
        onClick
          ? "cursor-pointer hover:-translate-y-0.5 hover:border-border-strong hover:shadow-md"
          : "hover:shadow-sm",
        className
      )}
      decoration={tremorColor ? "top" : undefined}
      decorationColor={tremorColor}
      onClick={onClick}
    >
      <Flex alignItems="start" className="mb-3">
        <Text className="font-medium leading-tight text-content-muted">{title}</Text>
        <div className={cn('h-8 w-8 rounded-lg flex items-center justify-center shrink-0', accentColor)}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </div>
      </Flex>

      <Metric className="mb-1">{value}</Metric>

      <Flex justifyContent="start" className="space-x-2 flex-wrap">
        <Text className="text-xs text-content-muted">{description}</Text>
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
