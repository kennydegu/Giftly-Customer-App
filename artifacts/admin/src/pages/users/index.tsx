import { useState } from "react";
import { useUsers, useUpdateUser } from "@/hooks/use-admin";
import { format } from "date-fns";
import { Search, UserCheck, UserX, Gift } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";

export default function Users() {
  const [search, setSearch] = useState("");
  const { data, isLoading } = useUsers({ q: search });
  const updateMut = useUpdateUser();
  const { toast } = useToast();

  const toggleStatus = async (user: any) => {
    try {
      await updateMut.mutateAsync({ id: user.id, isActive: !user.isActive });
      toast({ title: `User ${!user.isActive ? 'activated' : 'suspended'}` });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Error", description: err.message });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold text-foreground">Users</h1>
          <p className="text-muted-foreground mt-1">Manage platform accounts and activity.</p>
        </div>
      </div>

      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-border/50 flex gap-4 bg-muted/20">
          <div className="relative max-w-sm w-full">
            <Search className="absolute left-3 top-2.5 w-5 h-5 text-muted-foreground" />
            <Input 
              placeholder="Search by phone or name..." 
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-10 bg-white rounded-xl border-border/50 focus:border-primary"
            />
          </div>
        </div>

        {isLoading ? (
          <div className="p-12 text-center text-muted-foreground">Loading users...</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent bg-muted/20">
                  <TableHead className="font-semibold">User Details</TableHead>
                  <TableHead className="font-semibold">Contact</TableHead>
                  <TableHead className="font-semibold">Joined</TableHead>
                  <TableHead className="font-semibold">Activity</TableHead>
                  <TableHead className="font-semibold">Status</TableHead>
                  <TableHead className="font-semibold text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data?.users.map((user) => (
                  <TableRow key={user.id} className="group transition-colors">
                    <TableCell>
                      <div className="font-medium text-foreground">{user.name || "Unnamed User"}</div>
                      <div className="text-xs text-muted-foreground font-mono">ID: {user.id.slice(0,8)}...</div>
                    </TableCell>
                    <TableCell>
                      <div className="text-sm font-medium">{user.phone}</div>
                      <div className="text-xs text-muted-foreground">{user.email || "No email"}</div>
                    </TableCell>
                    <TableCell>
                      <div className="text-sm">{format(new Date(user.createdAt), "MMM d, yyyy")}</div>
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-3 text-sm">
                        <span className="flex items-center gap-1 text-primary bg-primary/10 px-2 py-0.5 rounded-md">
                          <Gift className="w-3 h-3" /> {user.giftsSent || 0} sent
                        </span>
                        <span className="flex items-center gap-1 text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-md">
                          <Gift className="w-3 h-3" /> {user.giftsReceived || 0} rcvd
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      {user.isActive !== false ? (
                        <Badge className="bg-green-100 text-green-800 border-green-200">Active</Badge>
                      ) : (
                        <Badge className="bg-red-100 text-red-800 border-red-200">Suspended</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <button 
                        onClick={() => toggleStatus(user)} 
                        className={`p-2 rounded-lg transition-colors text-sm font-medium flex items-center gap-1 ml-auto ${
                          user.isActive !== false 
                            ? 'text-red-500 hover:bg-red-50' 
                            : 'text-green-600 hover:bg-green-50'
                        }`}
                      >
                        {user.isActive !== false ? <><UserX className="w-4 h-4"/> Suspend</> : <><UserCheck className="w-4 h-4"/> Activate</>}
                      </button>
                    </TableCell>
                  </TableRow>
                ))}
                {(!data?.users || data.users.length === 0) && (
                  <TableRow>
                    <TableCell colSpan={6} className="h-32 text-center text-muted-foreground">
                      No users found.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>
    </div>
  );
}
