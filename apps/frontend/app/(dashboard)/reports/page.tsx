'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { BarChart, DonutChart, LineChart } from '@tremor/react';
import { DownloadCloud, TrendingUp, Users, CheckCircle, Activity, BarChart2, PieChart, TrendingUp as TrendingUpIcon } from 'lucide-react';
import { LoadingState, EmptyState, ErrorState } from '@/components/ui/state-patterns';
import { toast } from 'sonner';

export default function ReportsDashboard() {
  const [exporting, setExporting] = useState<string | null>(null);

  const { data: kpis, isLoading, isError, refetch } = useQuery({
    queryKey: ['dashboard-kpis'],
    queryFn: async () => (await apiClient.get('/reports/kpis')).data,
  });

  const handleExport = async (type: string) => {
    setExporting(type);
    try {
      await apiClient.post('/reports/export', { type });
      // The socket notification will handle the download link
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Export failed');
    } finally {
      setExporting(null);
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
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => handleExport('FINANCIAL')} disabled={exporting === 'FINANCIAL'}>
            <DownloadCloud className="w-4 h-4 mr-2" />
            {exporting === 'FINANCIAL' ? 'Exporting...' : 'Export Financials'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => handleExport('ACADEMIC')} disabled={exporting === 'ACADEMIC'}>
            <DownloadCloud className="w-4 h-4 mr-2" />
            {exporting === 'ACADEMIC' ? 'Export Academics' : 'Export Academics'}
          </Button>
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
            <div className="text-2xl font-bold">₹{kpis?.revenueThisMonth ? (kpis.revenueThisMonth).toLocaleString('en-IN') : '0'}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Active Students</CardTitle>
            <Users className="h-4 w-4 text-blue-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{kpis?.totalStudents || 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Active Leads</CardTitle>
            <CheckCircle className="h-4 w-4 text-violet-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{kpis?.activeLeads || 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Classes Today</CardTitle>
            <Activity className="h-4 w-4 text-orange-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{kpis?.todayClasses?.length || 0}</div>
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
                valueFormatter={(number) => `₹${(number / 100).toLocaleString('en-IN')}`}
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
