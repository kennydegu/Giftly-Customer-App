import { useDashboardStats } from "@/hooks/use-admin";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Gift, DollarSign, Users, Store, ArrowUpRight } from "lucide-react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

// Mock chart data for visualization
const chartData = [
  { name: "Mon", revenue: 1200 },
  { name: "Tue", revenue: 2100 },
  { name: "Wed", revenue: 1800 },
  { name: "Thu", revenue: 3200 },
  { name: "Fri", revenue: 2800 },
  { name: "Sat", revenue: 4500 },
  { name: "Sun", revenue: 3900 },
];

function StatCard({ title, value, subtext, icon: Icon, trend }: any) {
  return (
    <Card className="rounded-2xl border-border/50 shadow-sm hover:shadow-md transition-all">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
          <Icon className="w-5 h-5 text-primary" />
        </div>
      </CardHeader>
      <CardContent>
        <div className="text-3xl font-display font-bold">{value}</div>
        <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
          {trend && <span className="text-green-500 flex items-center"><ArrowUpRight className="w-3 h-3"/> {trend}</span>}
          {subtext}
        </p>
      </CardContent>
    </Card>
  );
}

export default function Dashboard() {
  const { data: stats, isLoading } = useDashboardStats();

  if (isLoading) return <div className="p-8 text-center text-muted-foreground">Loading dashboard...</div>;

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <StatCard 
          title="Total Revenue" 
          value={`$${stats?.totalRevenue.toLocaleString() || '0'}`}
          subtext="Lifetime processed"
          icon={DollarSign}
          trend="+14%"
        />
        <StatCard 
          title="Total Gifts" 
          value={stats?.totalGifts.toLocaleString() || '0'}
          subtext={`${stats?.pendingGifts || 0} pending redemption`}
          icon={Gift}
          trend="+5%"
        />
        <StatCard 
          title="Active Users" 
          value={stats?.totalUsers.toLocaleString() || '0'}
          subtext="Registered accounts"
          icon={Users}
        />
        <StatCard 
          title="Restaurants" 
          value={stats?.totalRestaurants.toLocaleString() || '0'}
          subtext="Platform partners"
          icon={Store}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2 rounded-2xl border-border/50 shadow-sm">
          <CardHeader>
            <CardTitle>Revenue Overview</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="colorRev" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.3}/>
                      <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="name" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke="#888888" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(v) => `$${v}`} />
                  <Tooltip 
                    contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 25px -5px rgba(0,0,0,0.1)' }}
                    itemStyle={{ color: 'hsl(var(--primary))', fontWeight: 600 }}
                  />
                  <Area type="monotone" dataKey="revenue" stroke="hsl(var(--primary))" strokeWidth={3} fillOpacity={1} fill="url(#colorRev)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-2xl border-border/50 shadow-sm">
          <CardHeader>
            <CardTitle>Quick Actions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <button className="w-full flex items-center justify-between p-4 rounded-xl border border-border hover:border-primary hover:bg-primary/5 transition-colors text-left">
              <div>
                <h4 className="font-semibold text-foreground">Add Restaurant</h4>
                <p className="text-sm text-muted-foreground">Onboard a new partner</p>
              </div>
              <Store className="w-5 h-5 text-primary" />
            </button>
            <button className="w-full flex items-center justify-between p-4 rounded-xl border border-border hover:border-primary hover:bg-primary/5 transition-colors text-left">
              <div>
                <h4 className="font-semibold text-foreground">Review Pending Gifts</h4>
                <p className="text-sm text-muted-foreground">{stats?.pendingGifts || 0} gifts awaiting redemption</p>
              </div>
              <Gift className="w-5 h-5 text-primary" />
            </button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
