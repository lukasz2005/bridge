import { useState } from "react";
import { useLocation } from "wouter";
import { motion } from "framer-motion";
import { useLogout, getGetMeQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Trophy, TableProperties, LogOut, Hash, ArrowRight } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LangSwitcher } from "@/components/layout/lang-switcher";

export default function Home() {
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const logoutMutation = useLogout();

  const [showJoin, setShowJoin] = useState(false);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState("");

  const handleLogout = () => {
    logoutMutation.mutate(undefined, {
      onSuccess: () => {
        queryClient.clear();
        setLocation("/");
      },
    });
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    if (c.length < 4) {
      setCodeError("Kod musi mieć co najmniej 4 znaki");
      return;
    }
    setLocation(`/stol/${c}`);
  };

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="border-b border-white/5 bg-background/80 backdrop-blur-sm">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-primary to-cyan-400 flex items-center justify-center shadow-lg shadow-primary/20">
              <span className="text-white text-base font-bold">♣</span>
            </div>
            <span className="font-display font-bold text-lg text-foreground">BrydżTurniej</span>
          </div>
          <div className="flex items-center gap-3">
            <LangSwitcher />
            <span className="text-sm text-muted-foreground hidden sm:block">
              Witaj, <span className="text-foreground font-medium">{user?.fullName}</span>
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleLogout}
              isLoading={logoutMutation.isPending}
            >
              <LogOut className="h-4 w-4 mr-2" />
              Wyloguj
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-16">
        <div className="w-full max-w-2xl">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <div className="text-center mb-12">
              <h1 className="text-4xl font-display font-bold text-foreground mb-3">
                Co chcesz zrobić?
              </h1>
              <p className="text-muted-foreground text-lg">
                Wybierz swój tryb i zacznij grać
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
              <motion.div
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="glass-panel rounded-3xl p-8 border border-white/10 hover:border-primary/30 cursor-pointer group transition-all duration-300 hover:shadow-primary/10 hover:shadow-2xl"
                onClick={() => setLocation("/tournaments")}
              >
                <div className="h-16 w-16 rounded-2xl bg-primary/20 border border-primary/30 flex items-center justify-center mb-6 group-hover:bg-primary/30 transition-colors">
                  <Trophy className="h-8 w-8 text-primary" />
                </div>
                <h2 className="text-2xl font-bold text-foreground mb-2">Tworzę turniej</h2>
                <p className="text-muted-foreground mb-6 leading-relaxed">
                  Zarządzaj turniejami, przypisuj graczy do stołów i generuj kody dołączenia.
                </p>
                <div className="flex items-center text-primary font-medium text-sm group-hover:gap-2 transition-all">
                  Przejdź do turniejów
                  <ArrowRight className="ml-1 h-4 w-4" />
                </div>
              </motion.div>

              <motion.div
                whileHover={{ scale: showJoin ? 1 : 1.02 }}
                whileTap={{ scale: 0.98 }}
                className={`glass-panel rounded-3xl p-8 border transition-all duration-300 ${
                  showJoin
                    ? "border-cyan-500/30 shadow-cyan-500/10 shadow-2xl"
                    : "border-white/10 hover:border-cyan-500/30 cursor-pointer group hover:shadow-cyan-500/10 hover:shadow-2xl"
                }`}
                onClick={() => !showJoin && setShowJoin(true)}
              >
                <div className={`h-16 w-16 rounded-2xl flex items-center justify-center mb-6 transition-colors ${
                  showJoin ? "bg-cyan-500/30 border border-cyan-500/40" : "bg-cyan-500/20 border border-cyan-500/30 group-hover:bg-cyan-500/30"
                }`}>
                  <TableProperties className="h-8 w-8 text-cyan-400" />
                </div>
                <h2 className="text-2xl font-bold text-foreground mb-2">Dołączam do stołu</h2>
                <p className="text-muted-foreground mb-6 leading-relaxed">
                  Wpisz kod turnieju otrzymany od organizatora i sprawdź swoje miejsce przy stole.
                </p>

                {showJoin ? (
                  <form onSubmit={handleJoin} className="space-y-3">
                    <div>
                      <div className="relative">
                        <Hash className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input
                          value={code}
                          onChange={(e) => { setCode(e.target.value.toUpperCase()); setCodeError(""); }}
                          placeholder="Wpisz kod turnieju"
                          className="pl-9 font-mono tracking-widest text-center uppercase"
                          maxLength={8}
                          autoFocus
                          error={codeError}
                        />
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="flex-1"
                        onClick={(e) => { e.stopPropagation(); setShowJoin(false); setCode(""); setCodeError(""); }}
                      >
                        Anuluj
                      </Button>
                      <Button type="submit" className="flex-1" size="sm">
                        Sprawdź stół
                        <ArrowRight className="ml-1 h-4 w-4" />
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex items-center text-cyan-400 font-medium text-sm group-hover:gap-2 transition-all">
                    Wpisz kod turnieju
                    <ArrowRight className="ml-1 h-4 w-4" />
                  </div>
                )}
              </motion.div>
            </div>
          </motion.div>
        </div>
      </main>
    </div>
  );
}
