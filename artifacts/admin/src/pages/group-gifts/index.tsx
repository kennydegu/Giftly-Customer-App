import { useState } from "react";
import { format } from "date-fns";
import { Eye, Users2, X } from "lucide-react";
import { useGroupGifts } from "@/hooks/use-admin";
import type { GroupGift } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

const STATUS_COLORS: Record<string, string> = {
  open: "bg-blue-100 text-blue-800 border-blue-200",
  funded: "bg-emerald-100 text-emerald-800 border-emerald-200",
  sent: "bg-green-100 text-green-800 border-green-200",
  cancelled: "bg-gray-100 text-gray-800 border-gray-200",
  expired: "bg-yellow-100 text-yellow-800 border-yellow-200",
};

function ProgressBar({ value, target }: { value: number; target: number }) {
  const pct = target > 0 ? Math.min(100, Math.round((value / target) * 100)) : 0;
  return (
    <div className="w-full">
      <div className="flex justify-between text-xs mb-1">
        <span className="font-semibold text-foreground">${value.toFixed(2)}</span>
        <span className="text-muted-foreground">of ${target.toFixed(2)} · {pct}%</span>
      </div>
      <div className="h-2 bg-muted rounded-full overflow-hidden">
        <div
          className="h-full bg-primary transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export default function GroupGiftsPage() {
  const [statusFilter, setStatusFilter] = useState("");
  const { data, isLoading } = useGroupGifts(statusFilter ? { status: statusFilter } : undefined);
  const [selected, setSelected] = useState<GroupGift | null>(null);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold text-foreground">Group Gifts</h1>
          <p className="text-muted-foreground mt-1">
            Pools where friends chip in together for one gift.
          </p>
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
            <option value="open">Open</option>
            <option value="funded">Funded</option>
            <option value="sent">Sent</option>
            <option value="cancelled">Cancelled</option>
            <option value="expired">Expired</option>
          </select>
        </div>

        {isLoading ? (
          <div className="p-12 text-center text-muted-foreground">Loading group gifts…</div>
        ) : !data?.groupGifts.length ? (
          <div className="p-12 text-center text-muted-foreground flex flex-col items-center gap-3">
            <Users2 className="w-10 h-10 opacity-40" />
            <div>No group gifts yet.</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent bg-muted/20">
                  <TableHead className="font-semibold">Date</TableHead>
                  <TableHead className="font-semibold">Restaurant</TableHead>
                  <TableHead className="font-semibold">Organizer / Recipient</TableHead>
                  <TableHead className="font-semibold w-[220px]">Progress</TableHead>
                  <TableHead className="font-semibold">Contributors</TableHead>
                  <TableHead className="font-semibold">Status</TableHead>
                  <TableHead className="font-semibold text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.groupGifts.map((gg) => (
                  <TableRow key={gg.id}>
                    <TableCell>
                      <div className="font-medium text-sm">
                        {format(new Date(gg.createdAt), "MMM d, yyyy")}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {format(new Date(gg.createdAt), "h:mm a")}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium text-foreground">{gg.restaurantName}</div>
                      <div className="text-xs text-muted-foreground">Code: {gg.shareCode}</div>
                    </TableCell>
                    <TableCell>
                      <div className="text-sm">
                        <span className="text-muted-foreground">From </span>
                        <span className="font-medium">{gg.organizerName || gg.organizerPhone || "—"}</span>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        To {gg.recipientName || gg.recipientPhone}
                      </div>
                    </TableCell>
                    <TableCell>
                      <ProgressBar value={gg.collectedAmount} target={gg.targetAmount} />
                    </TableCell>
                    <TableCell>
                      <span className="font-semibold">{gg.contributorCount}</span>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={STATUS_COLORS[gg.status] || ""}>
                        {gg.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <button
                        onClick={() => setSelected(gg)}
                        className="p-2 hover:bg-accent/10 rounded-lg transition-colors"
                        title="View details"
                      >
                        <Eye className="w-4 h-4 text-muted-foreground" />
                      </button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      <Dialog open={!!selected} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent className="max-w-2xl">
          <DialogTitle className="flex items-center justify-between">
            <span>Group Gift Details</span>
            <button
              onClick={() => setSelected(null)}
              className="p-1 hover:bg-accent/10 rounded"
            >
              <X className="w-4 h-4" />
            </button>
          </DialogTitle>
          {selected && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <div className="text-muted-foreground text-xs uppercase tracking-wide">Restaurant</div>
                  <div className="font-medium">{selected.restaurantName}</div>
                </div>
                <div>
                  <div className="text-muted-foreground text-xs uppercase tracking-wide">Status</div>
                  <Badge variant="outline" className={STATUS_COLORS[selected.status] || ""}>
                    {selected.status}
                  </Badge>
                </div>
                <div>
                  <div className="text-muted-foreground text-xs uppercase tracking-wide">Organizer</div>
                  <div className="font-medium">{selected.organizerName || "—"}</div>
                  <div className="text-xs text-muted-foreground">{selected.organizerPhone}</div>
                </div>
                <div>
                  <div className="text-muted-foreground text-xs uppercase tracking-wide">Recipient</div>
                  <div className="font-medium">{selected.recipientName || "—"}</div>
                  <div className="text-xs text-muted-foreground">{selected.recipientPhone}</div>
                </div>
                <div>
                  <div className="text-muted-foreground text-xs uppercase tracking-wide">Share Code</div>
                  <div className="font-mono">{selected.shareCode}</div>
                </div>
                <div>
                  <div className="text-muted-foreground text-xs uppercase tracking-wide">Resulting Gift</div>
                  <div className="font-mono text-xs">{selected.giftId || "—"}</div>
                </div>
              </div>

              <div>
                <div className="text-muted-foreground text-xs uppercase tracking-wide mb-2">Funding</div>
                <ProgressBar value={selected.collectedAmount} target={selected.targetAmount} />
              </div>

              <div>
                <div className="text-muted-foreground text-xs uppercase tracking-wide mb-2">
                  Contributions ({selected.contributions.length})
                </div>
                <div className="border border-border/50 rounded-lg max-h-64 overflow-auto">
                  {selected.contributions.length === 0 ? (
                    <div className="p-4 text-sm text-muted-foreground text-center">
                      No contributions yet.
                    </div>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Contributor</TableHead>
                          <TableHead>Amount</TableHead>
                          <TableHead>When</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {selected.contributions.map((c) => (
                          <TableRow key={c.id}>
                            <TableCell className="font-medium">{c.contributorName || c.contributorId}</TableCell>
                            <TableCell>${Number(c.amount).toFixed(2)}</TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {format(new Date(c.createdAt), "MMM d, h:mm a")}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
