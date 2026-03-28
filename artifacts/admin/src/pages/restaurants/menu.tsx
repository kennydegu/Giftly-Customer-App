import { useState } from "react";
import { useMenuItems, useCreateMenuItem, useUpdateMenuItem, useDeleteMenuItem } from "@/hooks/use-admin";
import { useRoute, Link } from "wouter";
import { Plus, Edit, Trash2, ArrowLeft, Image as ImageIcon } from "lucide-react";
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
  description: z.string().optional(),
  price: z.coerce.number().min(0, "Price must be positive"),
  category: z.string().min(1, "Category is required"),
  photo: z.string().optional(),
  dietaryTags: z.string().optional(), // We'll split by comma
  isPopular: z.boolean().default(false),
});

type FormData = z.infer<typeof formSchema>;

export default function MenuItems() {
  const [match, params] = useRoute("/restaurants/:id/menu");
  const restaurantId = params?.id || "";
  
  const { data, isLoading } = useMenuItems(restaurantId);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  
  const createMut = useCreateMenuItem();
  const updateMut = useUpdateMenuItem();
  const deleteMut = useDeleteMenuItem();
  const { toast } = useToast();

  const form = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: { name: "", description: "", price: 0, category: "", photo: "", dietaryTags: "", isPopular: false }
  });

  const openEdit = (item: any) => {
    setEditingId(item.id);
    form.reset({
      ...item,
      dietaryTags: item.dietaryTags?.join(", ") || "",
    });
    setIsDialogOpen(true);
  };

  const openCreate = () => {
    setEditingId(null);
    form.reset({ name: "", description: "", price: 0, category: "", photo: "", dietaryTags: "", isPopular: false });
    setIsDialogOpen(true);
  };

  const onSubmit = async (values: FormData) => {
    const payload = {
      ...values,
      restaurantId,
      dietaryTags: values.dietaryTags ? values.dietaryTags.split(",").map(t => t.trim()).filter(Boolean) : [],
    };
    
    try {
      if (editingId) {
        await updateMut.mutateAsync({ id: editingId, ...payload });
        toast({ title: "Item updated" });
      } else {
        await createMut.mutateAsync(payload);
        toast({ title: "Item created" });
      }
      setIsDialogOpen(false);
    } catch (err: any) {
      toast({ variant: "destructive", title: "Error", description: err.message });
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("Delete this menu item?")) return;
    try {
      await deleteMut.mutateAsync({ id, restaurantId });
      toast({ title: "Item deleted" });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Error", description: err.message });
    }
  };

  if (!match) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <Link href="/restaurants" className="text-primary hover:underline flex items-center gap-1 text-sm font-medium mb-2">
            <ArrowLeft className="w-4 h-4" /> Back to Restaurants
          </Link>
          <h1 className="text-3xl font-display font-bold text-foreground">Menu Items</h1>
          <p className="text-muted-foreground mt-1">Manage dishes for this location.</p>
        </div>
        <Button onClick={openCreate} className="rounded-xl px-6 bg-primary hover:bg-primary/90 text-white shadow-lg shadow-primary/20">
          <Plus className="w-5 h-5 mr-2" /> Add Item
        </Button>
      </div>

      <Card className="rounded-2xl border-border/50 shadow-sm overflow-hidden">
        {isLoading ? (
          <div className="p-12 text-center text-muted-foreground">Loading menu...</div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent bg-muted/20">
                  <TableHead className="font-semibold">Item</TableHead>
                  <TableHead className="font-semibold">Category</TableHead>
                  <TableHead className="font-semibold">Price</TableHead>
                  <TableHead className="font-semibold">Tags</TableHead>
                  <TableHead className="font-semibold text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data?.items.map((item) => (
                  <TableRow key={item.id} className="group transition-colors">
                    <TableCell>
                      <div className="flex items-center gap-3">
                        {item.photo ? (
                          <img src={item.photo} alt={item.name} className="w-12 h-12 rounded-lg object-cover bg-muted" />
                        ) : (
                          <div className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center text-muted-foreground">
                            <ImageIcon className="w-5 h-5" />
                          </div>
                        )}
                        <div>
                          <div className="font-medium text-foreground flex items-center gap-2">
                            {item.name}
                            {item.isPopular && <Badge className="bg-amber-100 text-amber-800 border-amber-200 text-[10px] px-1.5 py-0">Popular</Badge>}
                          </div>
                          <div className="text-xs text-muted-foreground line-clamp-1 max-w-[200px]">{item.description}</div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm font-medium">{item.category}</span>
                    </TableCell>
                    <TableCell>
                      <span className="font-semibold">${Number(item.price).toFixed(2)}</span>
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-1 flex-wrap max-w-[150px]">
                        {item.dietaryTags?.map(tag => (
                          <Badge key={tag} variant="outline" className="text-[10px] py-0">{tag}</Badge>
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button onClick={() => openEdit(item)} className="p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800 rounded-lg transition-colors">
                          <Edit className="w-4 h-4" />
                        </button>
                        <button onClick={() => handleDelete(item.id)} className="p-2 text-red-500 hover:bg-red-50 hover:text-red-600 rounded-lg transition-colors">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {(!data?.items || data.items.length === 0) && (
                  <TableRow>
                    <TableCell colSpan={5} className="h-32 text-center text-muted-foreground">
                      No menu items found. Add one to get started.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        )}
      </Card>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-xl rounded-3xl p-0 overflow-hidden">
          <div className="px-6 py-4 border-b border-border/50 bg-muted/20">
            <DialogTitle className="text-xl font-display">{editingId ? 'Edit Item' : 'Add Menu Item'}</DialogTitle>
          </div>
          <form onSubmit={form.handleSubmit(onSubmit)} className="p-6 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2 col-span-2">
                <label className="text-sm font-semibold">Name</label>
                <Input {...form.register("name")} className="rounded-xl" />
                {form.formState.errors.name && <p className="text-xs text-red-500">{form.formState.errors.name.message}</p>}
              </div>
              <div className="space-y-2">
                <label className="text-sm font-semibold">Price ($)</label>
                <Input type="number" step="0.01" {...form.register("price")} className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-semibold">Category</label>
                <Input {...form.register("category")} placeholder="e.g. Appetizers, Mains" className="rounded-xl" />
              </div>
              <div className="space-y-2 col-span-2">
                <label className="text-sm font-semibold">Description</label>
                <textarea {...form.register("description")} className="w-full p-3 rounded-xl border border-input bg-background focus:ring-2 focus:ring-primary outline-none transition-all resize-none h-20" />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-semibold">Photo URL</label>
                <Input {...form.register("photo")} placeholder="https://..." className="rounded-xl" />
              </div>
              <div className="space-y-2">
                <label className="text-sm font-semibold">Dietary Tags (comma separated)</label>
                <Input {...form.register("dietaryTags")} placeholder="vegan, gluten-free" className="rounded-xl" />
              </div>
              <div className="space-y-2 col-span-2 flex items-center gap-2 pt-2">
                <input type="checkbox" id="isPopular" {...form.register("isPopular")} className="w-4 h-4 rounded text-primary focus:ring-primary" />
                <label htmlFor="isPopular" className="text-sm font-semibold cursor-pointer">Mark as Popular</label>
              </div>
            </div>
            <div className="pt-4 flex justify-end gap-3">
              <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)} className="rounded-xl">Cancel</Button>
              <Button type="submit" disabled={createMut.isPending || updateMut.isPending} className="rounded-xl bg-primary hover:bg-primary/90">
                {editingId ? 'Save Changes' : 'Create Item'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
