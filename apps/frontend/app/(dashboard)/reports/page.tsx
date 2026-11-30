'use client';

import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { io } from 'socket.io-client';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { BarChart, DonutChart, LineChart } from '@tremor/react';
import { DownloadCloud, TrendingUp, Users, CheckCircle, Activity, BarChart2, PieChart, TrendingUp as TrendingUpIcon } from 'lucide-react';
import { LoadingState, EmptyState, ErrorState } from '@/components/ui/state-patterns';
import { toast } from 'sonner';
import { useAuthStore } from '@/store/auth-store';
import { formatCurrencyFromPaise } from '@/lib/formatters/currency';

export default function ReportsDashboard() {
  const activeBranchId = useAuthStore(s => s.activeBranchId);

  const { data: kpis, isLoading, isError, refetch } = useQuery({
    queryKey: ['dashboard-kpis', activeBranchId],
    queryFn: async () => (await apiClient.get('/reports/kpis', { params: { branchId: activeBranchId } })).data,
    enabled: !!activeBranchId,
  });

  const [isExporting, setIsExporting] = useState<string | null>(null);

  useEffect(() => {
    // Connect to the notifications namespace using HttpOnly cookies
    const socket = io((process.env.NEXT_PUBLIC_API_URL?.replace('/api/v1', '') || 'http://localhost:3001') + '/notifications', {
      path: '/socket.io',
      withCredentials: true,
      transports: ['websocket'],
    });

    socket.on('connect', () => {
      console.log('Reports websocket connected');
    });

    socket.on('notification.received', (notification: any) => {
      if (notification.type === 'REPORT_EXPORT_READY' && notification.metadata?.url) {
        setIsExporting(null);
        toast.success(
          <div>
            Report ready!{' '}
            <a href={notification.metadata.url} className="underline font-medium" target="_blank" rel="noreferrer">
              Download here
            </a>
          </div>,
          { duration: 10000 }
        );
      } else if (notification.type === 'REPORT_EXPORT_FAILED') {
        setIsExporting(null);
        toast.error('Report export failed. Please try again.');
      }
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  const EXPORT_OPTIONS = [
    { type: 'students', label: 'Export Students' },
    { type: 'leads', label: 'Export Leads' },
    { type: 'feeInvoices', label: 'Export Fee Invoices' },
  ] as const;

  const handleExport = async (type: 'students' | 'leads' | 'feeInvoices') => {
    try {
      setIsExporting(type);
      await apiClient.post('/reports/export', { type, branchId: activeBranchId });
      toast.info('Export started. You will be notified when it is ready.');
    } catch (error: unknown) {
      setIsExporting(null);
      toast.error((error as any).response?.data?.message || 'Failed to trigger export');
    }
  };

  if (isLoading) return (
    <div className="flex flex-col gap-6 p-6">
      <div className="flex justify-between items-center">
        <LoadingState type="list" count={1} className="w-1/3" />
      </div>
      <LoadingState type="card" count={4} />
      <LoadingState type="card" count={2} />
    </div>
  );

  if (isError) return (
    <div className="p-6">
      <ErrorState title="Failed to load analytics" onRetry={refetch} />
    </div>
  );

  const financialData = kpis?.financialSummary || [];
  const funnelData = kpis?.academicFunnel || [];
  const attendanceData = kpis?.attendanceTrends || [];

  return (
    <div className="flex flex-col gap-6 p-6">

      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Analytics & Reports</h1>
          <p className="text-sm text-slate-500">Real-time performance metrics and data exports.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {EXPORT_OPTIONS.map(({ type, label }) => (
            <Button
              key={type}
              variant="outline"
              size="sm"
              onClick={() => handleExport(type)}
              disabled={!!isExporting}
            >
              {isExporting === type ? (
                <Activity className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <DownloadCloud className="w-4 h-4 mr-2" />
              )}
              {label}
            </Button>
          ))}
        </div>
      </div>

      {/* Top Level KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Total Revenue (MTD)</CardTitle>
            <TrendingUp className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatCurrencyFromPaise(kpis?.realtime?.revenueThisMonth)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Active Students</CardTitle>
            <Users className="h-4 w-4 text-blue-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{kpis?.realtime?.totalStudents || 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Active Leads</CardTitle>
            <CheckCircle className="h-4 w-4 text-violet-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{kpis?.realtime?.activeLeads || 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Classes Today</CardTitle>
            <Activity className="h-4 w-4 text-orange-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{kpis?.realtime?.todayClasses?.length || 0}</div>
          </CardContent>
        </Card>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

        {/* Revenue Chart */}
        <Card className="col-span-1 shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
          <CardHeader>
            <CardTitle>Revenue Collection</CardTitle>
            <CardDescription>Monthly aggregated fee transactions</CardDescription>
          </CardHeader>
          <CardContent>
            {financialData.length > 0 ? (
              <BarChart
                data={financialData}
                index="month"
                categories={['total_collected']}
                colors={['blue']}
                valueFormatter={(number) => formatCurrencyFromPaise(number)}
                yAxisWidth={80}
                className="h-72 mt-4"
                showLegend={false}
              />
            ) : (
              <EmptyState icon={BarChart2} title="No Revenue Data" description="There is not enough data to visualize revenue collection yet." className="h-72 border-0" />
            )}
          </CardContent>
        </Card>

        {/* Lead Sources Pie */}
        <Card className="col-span-1 shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
          <CardHeader>
            <CardTitle>Lead Sources Funnel</CardTitle>
            <CardDescription>Distribution of prospective student acquisition</CardDescription>
          </CardHeader>
          <CardContent>
            {funnelData.length > 0 ? (
              <div className="h-72 mt-4 flex items-center justify-center">
                <DonutChart
                  data={funnelData}
                  category="value"
                  index="name"
                  colors={['blue', 'emerald', 'amber', 'orange', 'indigo', 'rose']}
                  className="w-full h-full"
                />
              </div>
            ) : (
              <EmptyState icon={PieChart} title="No Lead Data" description="There is no lead data available for the funnel." className="h-72 border-0" />
            )}
          </CardContent>
        </Card>

        {/* Attendance Line Chart */}
        <Card className="col-span-1 lg:col-span-2 shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
          <CardHeader>
            <CardTitle>Batch Attendance Trends</CardTitle>
            <CardDescription>Weekly aggregated student presence vs absence</CardDescription>
          </CardHeader>
          <CardContent>
            {attendanceData.length > 0 ? (
              <LineChart
                data={attendanceData}
                index="week"
                categories={['present', 'absent']}
                colors={['emerald', 'red']}
                className="h-72 mt-4"
              />
            ) : (
              <EmptyState icon={TrendingUpIcon} title="No Attendance Data" description="Weekly attendance trends will appear here once recorded." className="h-72 border-0" />
            )}
          </CardContent>
        </Card>

      </div>
    </div>
  );
}
