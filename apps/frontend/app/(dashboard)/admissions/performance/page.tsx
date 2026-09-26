'use client';

import { useQuery } from '@tanstack/react-query';
import { apiClient } from '@/lib/api/client';
import { useAuthStore } from '@/store/auth-store';
import { BarChart, DonutChart } from '@tremor/react';
import { LoadingState, EmptyState, ErrorState } from '@/components/ui/state-patterns';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { BarChart2, PieChart, Users } from 'lucide-react';

export default function PerformanceDashboard() {
  const activeBranchId = useAuthStore(s => s.activeBranchId);

  const { data: leads = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['leads', activeBranchId],
    queryFn: async () => {
      const res = await apiClient.get('/admissions/leads', { params: { branchId: activeBranchId } });
      return res.data;
    },
    enabled: !!activeBranchId,
  });

  if (isLoading) return (
    <div className="flex flex-col gap-6 max-w-7xl mx-auto py-6 px-4 sm:px-6">
      <LoadingState type="list" count={1} className="w-1/3" />
      <div className="grid md:grid-cols-2 gap-6">
        <LoadingState type="card" count={1} className="grid-cols-1" />
        <LoadingState type="card" count={1} className="grid-cols-1" />
        <LoadingState type="card" count={1} className="md:col-span-2 grid-cols-1" />
      </div>
    </div>
  );
  
  if (isError) return (
    <div className="py-6 px-4 max-w-7xl mx-auto">
      <ErrorState title="Failed to load performance analytics" onRetry={refetch} />
    </div>
  );

  // Process data for charts
  const statusCounts = leads.reduce((acc: any, lead: any) => {
    acc[lead.status] = (acc[lead.status] || 0) + 1;
    return acc;
  }, {});

  const funnelData = [
    { name: 'New Leads', value: statusCounts['NEW'] || 0 },
    { name: 'Contacted', value: statusCounts['CONTACTED'] || 0 },
    { name: 'Demo', value: statusCounts['DEMO_SCHEDULED'] || 0 },
    { name: 'Counseled', value: statusCounts['COUNSELED'] || 0 },
    { name: 'Admission', value: statusCounts['ADMISSION_PENDING'] || 0 },
    { name: 'Converted', value: statusCounts['CONVERTED'] || 0 },
  ].filter(d => d.value > 0);

  const sourceCounts = leads.reduce((acc: any, lead: any) => {
    const src = lead.source || 'Unknown';
    acc[src] = (acc[src] || 0) + 1;
    return acc;
  }, {});

  const sourceData = Object.keys(sourceCounts).map(key => ({
    name: key,
    value: sourceCounts[key]
  }));

  // Counselor Performance
  const counselorMap = leads.reduce((acc: any, lead: any) => {
    const counselor = lead.assignedCounselor?.email || 'Unassigned';
    if (!acc[counselor]) acc[counselor] = { name: counselor, Total: 0, Converted: 0, Lost: 0 };
    acc[counselor].Total += 1;
    if (lead.status === 'CONVERTED') acc[counselor].Converted += 1;
    if (lead.status === 'LOST') acc[counselor].Lost += 1;
    return acc;
  }, {});

  const counselorData = Object.values(counselorMap);

  return (
    <div className="flex flex-col gap-6 max-w-7xl mx-auto py-6 px-4 sm:px-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold tracking-tight">Performance Analytics</h1>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <Card className="shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
          <CardHeader>
            <CardTitle>Conversion Funnel</CardTitle>
            <CardDescription>Drop-off rates across stages</CardDescription>
          </CardHeader>
          <CardContent>
            {funnelData.length > 0 ? (
              <BarChart
                data={funnelData}
                index="name"
                categories={['value']}
                colors={['indigo']}
                layout="vertical"
                className="h-72 mt-4"
                showLegend={false}
              />
            ) : (
              <EmptyState icon={BarChart2} title="No Funnel Data" description="There are no active leads in the funnel." className="h-72 border-0" />
            )}
          </CardContent>
        </Card>

        <Card className="shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
          <CardHeader>
            <CardTitle>Lead Sources</CardTitle>
            <CardDescription>Distribution of inbound channels</CardDescription>
          </CardHeader>
          <CardContent>
            {sourceData.length > 0 ? (
              <div className="h-72 mt-4 flex items-center justify-center">
                <DonutChart
                  data={sourceData}
                  category="value"
                  index="name"
                  colors={['blue', 'emerald', 'amber', 'orange', 'fuchsia', 'pink']}
                  className="w-full h-full"
                />
              </div>
            ) : (
              <EmptyState icon={PieChart} title="No Source Data" description="There is no source data for leads." className="h-72 border-0" />
            )}
          </CardContent>
        </Card>

        <Card className="md:col-span-2 shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
          <CardHeader>
            <CardTitle>Counselor Performance</CardTitle>
            <CardDescription>Lead handling and conversion ratios per counselor</CardDescription>
          </CardHeader>
          <CardContent>
            {counselorData.length > 0 ? (
              <BarChart
                data={counselorData as any[]}
                index="name"
                categories={['Converted', 'Lost', 'Total']}
                colors={['emerald', 'red', 'slate']}
                className="h-72 mt-4"
                yAxisWidth={40}
              />
            ) : (
              <EmptyState icon={Users} title="No Counselor Data" description="There are no leads assigned to counselors." className="h-72 border-0" />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
