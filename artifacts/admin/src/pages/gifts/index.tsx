import { useState } from "react";
import { useGifts, useRefundGift } from "@/hooks/use-admin";
import { format } from "date-fns";
import { Search, Eye, RefreshCw, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";

const STATUS_COLORS: Record<string, string> = {
  scheduled: "bg-purple-100 text-purple-800 border-purple-200",
  pending: "bg-yellow-100 text-yellow-800 border-yellow-200",
  paid: "bg-blue-100 text-blue-800 border-blue-200",
  redeemed: "bg-green-100 text-green-800 border-green-200",
  expired: "bg-gray-100 text-gray-800 border-gray-200",
  refunded: "bg-red-100 text-red-800 border-red-200",
};

function formatScheduledLabel(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return format(d, "MMM d");
}

export default function Gifts() {
  const [statusFilter, setStatusFilter] = useState("");
  const { data, isLoading } = useGifts(statusFilter ? { status: statusFilter } : undefined);
  const refundMut = useRefundGift();
  const { toast } = useToast();
  
  const [selectedGift, setSelectedGift] = useState<any>(null);

  const handleRefund = async (id: string) => {
    if (!confirm("Are you sure you want to refund this gift? This cannot be undone.")) return;
    try {
      await refundMut.mutateAsync(id);
      toast({ title: "Gift refunded successfully" });
      setSelectedGift(null);
    } catch (err: any) {
      toast({ variant: "destructive", title: "Refund failed", description: err.message });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold text-foreground">Gifts & Orders</h1>
          <p className="text-muted-foreground mt-1">Monitor all gifting activity across the platform.</p>
        </div>
      </div>

      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-border/50 flex flex-wrap gap-4 bg-muted/20">
          <select 
            value={statusFilter} 
            onChange={(e) => setStatusFilter(e.target.value)}
            className="p-2.5 rounded-xl border border-border/50 bg-white text-sm outline-none focus:ring-2 focus:ring-primary min-w-[150px]"
          >
            <option value="">All Statuses</option>
            <option value="scheduled">Scheduled</option>
            <option value="paid">Paid (Unredeemed)</option>
            <option value="redeemed">Redeemed</option>
            <option value="expired">Expired</option>
            <option value="refunded">Refunded</option>
          </select>
        </div>

        {isLoading ? (
          <div className="p-12 text-center text-muted-foreground">Loading gifts...</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent bg-muted/20">
                  <TableHead className="font-semibold">Date</TableHead>
                  <TableHead className="font-semibold">Restaurant</TableHead>
                  <TableHead className="font-semibold">From / To</TableHead>
                  <TableHead className="font-semibold">Amount</TableHead>
                  <TableHead className="font-semibold">Status</TableHead>
                  <TableHead className="font-semibold text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data?.gifts.map((gift) => (
                  <TableRow key={gift.id} className="group transition-colors">
                    <TableCell>
                      <div className="font-medium text-sm text-foreground">
                        {format(new Date(gift.createdAt), "MMM d, yyyy")}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {format(new Date(gift.createdAt), "h:mm a")}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium text-foreground">{gift.restaurantName}</div>
                      <div className="text-xs text-muted-foreground break-words max-w-[150px]">ID: {gift.id.slice(0,8)}...</div>
                    </TableCell>
                    <TableCell>
                      <div className="text-sm"><span className="text-muted-foreground">Fr:</span> {gift.senderPhone || "Unknown"}</div>
                      <div className="text-sm"><span className="text-muted-foreground">To:</span> {gift.recipientPhone}</div>
                    </TableCell>
                    <TableCell>
                      <div className="font-semibold text-foreground">${Number(gift.totalAmount).toFixed(2)}</div>
                    </TableCell>
                    <TableCell>
                      <Badge className={`${STATUS_COLORS[gift.status] || STATUS_COLORS.pending} uppercase text-[10px] tracking-wider font-bold`}>
                        {gift.status === "scheduled" && (gift as any).scheduledFor
                          ? `Scheduled · ${formatScheduledLabel((gift as any).scheduledFor)}`
                          : gift.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <button onClick={() => setSelectedGift(gift)} className="p-2 text-primary hover:bg-primary/10 rounded-lg transition-colors font-medium text-sm flex items-center gap-1 ml-auto">
                        <Eye className="w-4 h-4" /> View
                      </button>
                    </TableCell>
                  </TableRow>
                ))}
                {(!data?.gifts || data.gifts.length === 0) && (
                  <TableRow>
                    <TableCell colSpan={6} className="h-32 text-center text-muted-foreground">
                      No gifts found.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      <Dialog open={!!selectedGift} onOpenChange={(open) => !open && setSelectedGift(null)}>
        {selectedGift && (
          <DialogContent className="max-w-md rounded-3xl p-0 overflow-hidden">
            <div className="px-6 py-4 border-b border-border/50 bg-muted/20 flex justify-between items-center">
              <DialogTitle className="text-xl font-display">Gift Details</DialogTitle>
              <Badge className={`${STATUS_COLORS[selectedGift.status] || STATUS_COLORS.pending} uppercase text-xs tracking-wider font-bold`}>
                {selectedGift.status}
              </Badge>
            </div>
            
            <div className="p-6 space-y-6">
              <div className="space-y-4">
                <div className="flex justify-between pb-4 border-b border-border/50">
                  <div>
                    <p className="text-xs text-muted-foreground uppercase font-semibold">Restaurant</p>
                    <p className="font-medium text-base">{selectedGift.restaurantName}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground uppercase font-semibold">Occasion</p>
                    <p className="font-medium text-base">{selectedGift.occasion || "None"}</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 pb-4 border-b border-border/50">
                  <div>
                    <p className="text-xs text-muted-foreground uppercase font-semibold mb-1">Sender</p>
                    <p className="text-sm">{selectedGift.senderPhone || "Anonymous"}</p>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground uppercase font-semibold mb-1">Recipient</p>
                    <p className="text-sm">{selectedGift.recipientPhone}</p>
                  </div>
                </div>

                <div>
                  <p className="text-xs text-muted-foreground uppercase font-semibold mb-2">Items</p>
                  <ul className="space-y-2">
                    {selectedGift.items?.map((item: any, i: number) => (
                      <li key={i} className="flex justify-between text-sm bg-muted/30 p-2 rounded-lg">
                        <span>{item.quantity}x {item.name}</span>
                        <span className="font-medium">${(item.price * item.quantity).toFixed(2)}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="mt-3 pt-3 border-t border-border/50 flex justify-between text-sm">
                    <span className="text-muted-foreground">Subtotal</span>
                    <span>${Number(selectedGift.subtotal).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-sm mt-1">
                    <span className="text-muted-foreground">Fee</span>
                    <span>${Number(selectedGift.feeAmount).toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-lg mt-2 pt-2 border-t border-border">
                    <span>Total</span>
                    <span className="text-primary">${Number(selectedGift.totalAmount).toFixed(2)}</span>
                  </div>
                </div>

                {selectedGift.message && (
                  <div className="bg-primary/5 p-4 rounded-xl border border-primary/10">
                    <p className="text-xs text-primary uppercase font-semibold mb-1">Gift Message</p>
                    <p className="text-sm italic text-foreground/80">"{selectedGift.message}"</p>
                  </div>
                )}
              </div>

              {selectedGift.status === "paid" && (
                <div className="pt-4 border-t border-border/50">
                  <button 
                    onClick={() => handleRefund(selectedGift.id)}
                    disabled={refundMut.isPending}
                    className="w-full py-3 rounded-xl bg-red-100 hover:bg-red-200 text-red-700 font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <RefreshCw className="w-4 h-4" /> 
                    {refundMut.isPending ? "Processing..." : "Refund Gift"}
                  </button>
                  <p className="text-xs text-center text-muted-foreground mt-2">
                    Refunding will cancel the gift and return funds to the sender.
                  </p>
                </div>
              )}
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
