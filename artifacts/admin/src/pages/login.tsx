import { useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { useLocation } from "wouter";
import { Gift, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { motion } from "framer-motion";

export default function Login() {
  const [password, setPassword] = useState("");
  const { login, isLoggingIn } = useAuth();
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await login(password);
      setLocation("/dashboard");
      toast({ title: "Welcome back", description: "Successfully signed in." });
    } catch (err: any) {
      toast({ 
        variant: "destructive", 
        title: "Login failed", 
        description: err.message || "Invalid password." 
      });
    }
  };

  return (
    <div className="min-h-screen relative flex items-center justify-center overflow-hidden bg-zinc-50">
      {/* Background Image using Unsplash placeholder as fallback, but configured to use generated image */}
      <div 
        className="absolute inset-0 z-0 bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: `url(${import.meta.env.BASE_URL}images/auth-bg.png)` }}
      />
      <div className="absolute inset-0 z-0 bg-black/20 backdrop-blur-[2px]" />

      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4, ease: "easeOut" }}
        className="relative z-10 w-full max-w-md p-8 sm:p-10 glass-panel rounded-3xl"
      >
        <div className="flex justify-center mb-8">
          <div className="w-16 h-16 bg-primary/10 rounded-2xl flex items-center justify-center shadow-inner">
            <Gift className="w-8 h-8 text-primary" />
          </div>
        </div>
        
        <h1 className="text-3xl font-display font-bold text-center text-slate-900 mb-2">
          GiftBite Portal
        </h1>
        <p className="text-center text-slate-600 mb-8">
          Enter your administrative password to continue.
        </p>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="space-y-2">
            <label className="text-sm font-semibold text-slate-700">Admin Password</label>
            <div className="relative">
              <Lock className="absolute left-3 top-3 w-5 h-5 text-slate-400" />
              <Input 
                type="password" 
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="••••••••"
                className="pl-10 py-6 text-lg rounded-xl bg-white/50 border-slate-200 focus:bg-white focus:ring-primary/20"
                required
              />
            </div>
          </div>
          
          <Button 
            type="submit" 
            disabled={isLoggingIn}
            className="w-full py-6 text-lg rounded-xl bg-primary hover:bg-primary/90 text-white shadow-lg shadow-primary/25 hover:shadow-xl hover:shadow-primary/30 transition-all hover:-translate-y-0.5"
          >
            {isLoggingIn ? "Authenticating..." : "Sign In"}
          </Button>
        </form>
      </motion.div>
    </div>
  );
}
