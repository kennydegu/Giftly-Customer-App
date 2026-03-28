import { useState } from "react";
import { useRestaurants, useCreateRestaurant, useUpdateRestaurant, useDeleteRestaurant } from "@/hooks/use-admin";
import { Link } from "wouter";
import { Plus, Edit, Trash2, Utensils, Search } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useToast } from "@/hooks/use-toast";

const formSchema = z.object({
  name: z.string().min(1, "Name is required"),
  address: z.string().min(1, "Address is required"),
  city: z.string().min(1, "City is required"),
  state: z.string().min(2, "State is required"),
  zip: z.string().min(1, "ZIP is required"),
  phone: z.string().min(1, "Phone is required"),
  cuisineType: z.string().min(1, "Cuisine is required"),
  description: z.string().optional(),
  priceRange: z.string().optional(),
  hours: z.string().optional(),
});

type FormData = z.infer<typeof formSchema>;

export default function Restaurants() {
  const [search, setSearch] = useState("");
  const { data, isLoading } = useRestaurants({ q: search });
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  
  const createMut = useCreateRestaurant();
  const updateMut = useUpdateRestaurant();
  const deleteMut = useDeleteRestaurant();
  const { toast } = useToast();

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: "", address: "", city: "", state: "", zip: "", phone: "", cuisineType: "", description: "", priceRange: "$$", hours: "" }
  });

  const openEdit = (restaurant: any) => {
    setEditingId(restaurant.id);
    form.reset(restaurant);
    setIsDialogOpen(true);
  };

  const openCreate = () => {
    setEditingId(null);
    form.reset({ name: "", address: "", city: "", state: "", zip: "", phone: "", cuisineType: "", description: "", priceRange: "$$", hours: "" });
    setIsDialogOpen(true);
  };

  const onSubmit = async (values: FormData) => {
    try {
      if (editingId) {
        await updateMut.mutateAsync({ id: editingId, ...values });
        toast({ title: "Restaurant updated" });
      } else {
        await createMut.mutateAsync(values);
        toast({ title: "Restaurant created" });
      }
      setIsDialogOpen(false);
    } catch (err: any) {
      toast({ variant: "destructive", title: "Error", description: err.message });
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Are you sure? This will hide the restaurant from the app.")) return;
    try {
      await deleteMut.mutateAsync(id);
      toast({ title: "Restaurant deleted" });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Error", description: err.message });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold text-foreground">Restaurants</h1>
          <p className="text-muted-foreground mt-1">Manage partner restaurants and locations.</p>
        </div>
        <Button onClick={openCreate} className="rounded-xl px-6 bg-primary hover:bg-primary/90 text-white shadow-lg shadow-primary/20">
          <Plus className="w-5 h-5 mr-2" /> Add Restaurant
        </Button>
      </div>

      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        <div className="p-4 border-b border-border/50 flex gap-4 bg-muted/20">
          <div className="relative max-w-sm w-full">
            <Search className="absolute left-3 top-2.5 w-5 h-5 text-muted-foreground" />
            <Input 
              placeholder="Search restaurants..." 
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-10 bg-white rounded-xl border-border/50 focus:border-primary"
            />
          </div>
        </div>

        {isLoading ? (
          <div className="p-12 text-center text-muted-foreground">Loading...</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="font-semibold">Name & Location</TableHead>
                  <TableHead className="font-semibold">Details</TableHead>
                  <TableHead className="font-semibold">Stats</TableHead>
                  <TableHead className="font-semibold">Status</TableHead>
                  <TableHead className="font-semibold text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data?.restaurants.map((r) => (
                  <TableRow key={r.id} className="group transition-colors">
                    <TableCell>
                      <div className="font-medium text-foreground text-base">{r.name}</div>
                      <div className="text-sm text-muted-foreground">{r.city}, {r.state}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="rounded-lg font-normal bg-secondary text-secondary-foreground mb-1 block w-max">{r.cuisineType}</Badge>
                      <div className="text-xs text-muted-foreground">{r.priceRange}</div>
                    </TableCell>
                    <TableCell>
                      <div className="text-sm">{r.rating ? `${r.rating} ★` : 'No ratings'}</div>
                      <div className="text-xs text-muted-foreground">{r.reviewCount || 0} reviews</div>
                    </TableCell>
                    <TableCell>
                      {r.isActive !== false ? (
                        <Badge className="bg-green-100 text-green-800 hover:bg-green-100 border-green-200">Active</Badge>
                      ) : (
                        <Badge className="bg-gray-100 text-gray-800 hover:bg-gray-100 border-gray-200">Inactive</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Link href={`/restaurants/${r.id}/menu`} className="p-2 text-primary hover:bg-primary/10 rounded-lg transition-colors" title="Manage Menu">
                          <Utensils className="w-4 h-4" />
                        </Link>
                        <button onClick={() => openEdit(r)} className="p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800 rounded-lg transition-colors" title="Edit">
                          <Edit className="w-4 h-4" />
                        </button>
                        <button onClick={() => handleDelete(r.id)} className="p-2 text-red-500 hover:bg-red-50 hover:text-red-600 rounded-lg transition-colors" title="Delete">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {(!data?.restaurants || data.restaurants.length === 0) && (
                  <TableRow>
                    <TableCell colSpan={5} className="h-32 text-center text-muted-foreground">
                      No restaurants found.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-2xl rounded-3xl p-0 overflow-hidden">
          <div className="px-6 py-4 border-b border-border/50 bg-muted/20">
            <DialogTitle className="text-xl font-display">{editingId ? 'Edit Restaurant' : 'Add New Restaurant'}</DialogTitle>
          </div>
          <form onSubmit={form.handleSubmit(onSubmit)} className="p-6 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-semibold text-foreground">Name</label>
                <Input {...form.register("name")} className="rounded-xl bg-muted/50" />
                {form.formState.errors.name && <p className="text-xs text-red-500">{form.formState.errors.name.message}</p>}
              </div>
              <div className="space-y-2">
                <label className="text-sm font-semibold text-foreground">Phone</label>
                <Input {...form.register("phone")} className="rounded-xl bg-muted/50" />
              </div>
              <div className="space-y-2 col-span-2">
                <label className="text-sm font-semibold text-foreground">Address</label>
                <Input {...form.register("address")} className="rounded-xl bg-muted/50" />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-semibold text-foreground">City</label>
                <Input {...form.register("city")} className="rounded-xl bg-muted/50" />
              </div>
              <div className="space-y-2 grid grid-cols-2 gap-2">
                <div>
                  <label className="text-sm font-semibold text-foreground">State</label>
                  <Input {...form.register("state")} className="rounded-xl bg-muted/50" />
                </div>
                <div>
                  <label className="text-sm font-semibold text-foreground">ZIP</label>
                  <Input {...form.register("zip")} className="rounded-xl bg-muted/50" />
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-semibold text-foreground">Cuisine Type</label>
                <Input {...form.register("cuisineType")} placeholder="e.g. Italian, Sushi" className="rounded-xl bg-muted/50" />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-semibold text-foreground">Price Range</label>
                <Input {...form.register("priceRange")} placeholder="$, $$, $$$" className="rounded-xl bg-muted/50" />
              </div>
              <div className="space-y-2 col-span-2">
                <label className="text-sm font-semibold text-foreground">Description</label>
                <textarea {...form.register("description")} className="w-full p-3 rounded-xl border border-input bg-muted/50 focus:ring-2 focus:ring-primary focus:border-transparent outline-none transition-all resize-none h-24" />
              </div>
            </div>
            <div className="pt-4 flex justify-end gap-3">
              <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)} className="rounded-xl">Cancel</Button>
              <Button type="submit" disabled={createMut.isPending || updateMut.isPending} className="rounded-xl bg-primary hover:bg-primary/90">
                {editingId ? 'Save Changes' : 'Create Restaurant'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
