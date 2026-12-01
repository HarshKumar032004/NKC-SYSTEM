import React from 'react';
import { Card, Metric, Text, Flex, BadgeDelta, type Color } from '@tremor/react';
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
        'relative overflow-hidden rounded-xl border border-border bg-card shadow-xs transition-[transform,box-shadow,border-color] duration-200',
        onClick
          ? 'cursor-pointer hover:-translate-y-0.5 hover:border-border-strong hover:shadow-md'
          : 'hover:shadow-sm',
        className
      )}
      decoration={tremorColor ? 'top' : undefined}
      decorationColor={tremorColor}
      onClick={onClick}
    >
      <Flex alignItems="start" className="mb-3">
        <Text className="font-medium leading-tight text-muted-foreground">{title}</Text>
        <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg', accentColor)}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </div>
      </Flex>

      <Metric className="numeric mb-1 text-foreground">{value}</Metric>

      <Flex justifyContent="start" className="flex-wrap space-x-2">
        <Text className="text-xs text-muted-foreground">{description}</Text>
        {trend && (
          <BadgeDelta
            deltaType={isPositive ? 'moderateIncrease' : 'moderateDecrease'}
            size="xs"
          >
            {trend.label}
          </BadgeDelta>
        )}
      </Flex>
    </Card>
  );
}
