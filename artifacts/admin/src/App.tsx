import { Switch, Route, Router as WouterRouter, Redirect, useLocation } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";

// Components & Layout
import { AdminLayout } from "@/components/layout/AdminLayout";
import { useAuth } from "@/hooks/use-auth";

// Pages
import Login from "@/pages/login";
import Dashboard from "@/pages/dashboard";
import Restaurants from "@/pages/restaurants/index";
import MenuItems from "@/pages/restaurants/menu";
import Gifts from "@/pages/gifts/index";
import GroupGifts from "@/pages/group-gifts/index";
import Users from "@/pages/users/index";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

function ProtectedRoute({ component: Component }: { component: any }) {
  const { isAuthenticated, isLoading } = useAuth();
  
  if (isLoading) return null;
  if (!isAuthenticated) return <Redirect to="/login" />;
  
  return (
    <AdminLayout>
      <Component />
    </AdminLayout>
  );
}

function Router() {
  const { isAuthenticated, isLoading } = useAuth();
  const [location] = useLocation();

  if (isLoading) return null;

  // Redirect root to dashboard or login
  if (location === "/") {
    return isAuthenticated ? <Redirect to="/dashboard" /> : <Redirect to="/login" />;
  }

  return (
    <Switch>
      <Route path="/login">
        {isAuthenticated ? <Redirect to="/dashboard" /> : <Login />}
      </Route>
      
      <Route path="/dashboard"><ProtectedRoute component={Dashboard} /></Route>
      <Route path="/restaurants"><ProtectedRoute component={Restaurants} /></Route>
      <Route path="/restaurants/:id/menu"><ProtectedRoute component={MenuItems} /></Route>
      <Route path="/gifts"><ProtectedRoute component={Gifts} /></Route>
      <Route path="/group-gifts"><ProtectedRoute component={GroupGifts} /></Route>
      <Route path="/users"><ProtectedRoute component={Users} /></Route>
      
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
