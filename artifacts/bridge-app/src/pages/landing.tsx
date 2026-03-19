import { useState } from "react";
import { useLocation, Link } from "wouter";
import { motion } from "framer-motion";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useLogin, useRegister, getGetMeQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Swords, LogIn, UserPlus, TableProperties } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";

const loginSchema = z.object({
  email: z.string().email("Nieprawidłowy adres email"),
  password: z.string().min(1, "Wprowadź hasło"),
});

const registerSchema = z.object({
  fullName: z.string().min(2, "Imię i nazwisko musi mieć co najmniej 2 znaki"),
  username: z.string().min(3, "Min. 3 znaki").regex(/^[a-zA-Z0-9_]+$/, "Tylko litery, cyfry i _"),
  email: z.string().email("Nieprawidłowy adres email"),
  password: z.string().min(6, "Hasło musi mieć co najmniej 6 znaków"),
});

type LoginForm = z.infer<typeof loginSchema>;
type RegisterForm = z.infer<typeof registerSchema>;

export default function Landing() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const [modalMode, setModalMode] = useState<"none" | "login" | "register">("none");
  const [globalError, setGlobalError] = useState<string | null>(null);

  const loginMutation = useLogin();
  const registerMutation = useRegister();

  const loginForm = useForm<LoginForm>({ resolver: zodResolver(loginSchema) });
  const registerForm = useForm<RegisterForm>({ resolver: zodResolver(registerSchema) });

  const onLogin = (data: LoginForm) => {
    setGlobalError(null);
    loginMutation.mutate(
      { data },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
          setLocation("/tournaments");
        },
        onError: (err: any) => {
          setGlobalError(err.error || "Wystąpił błąd podczas logowania");
        },
      }
    );
  };

  const onRegister = (data: RegisterForm) => {
    setGlobalError(null);
    registerMutation.mutate(
      { data },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
          setLocation("/tournaments");
        },
        onError: (err: any) => {
          setGlobalError(err.error || "Wystąpił błąd podczas rejestracji");
        },
      }
    );
  };

  return (
    <div className="relative min-h-screen overflow-hidden flex flex-col items-center justify-center">
      {/* Background Image */}
      <div className="absolute inset-0 z-0">
        <img 
          src={`${import.meta.env.BASE_URL}images/hero-bg.png`} 
          alt="Abstract bridge background" 
          className="w-full h-full object-cover opacity-80 mix-blend-screen"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-background/40 via-background/80 to-background"></div>
      </div>

      <div className="relative z-10 w-full max-w-4xl px-6 text-center">
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: "easeOut" }}
          className="space-y-8"
        >
          <div className="mx-auto flex h-24 w-24 items-center justify-center rounded-3xl bg-gradient-to-br from-primary to-cyan-400 shadow-2xl shadow-primary/30">
            <Swords className="h-12 w-12 text-white" />
          </div>
          
          <div className="space-y-4">
            <h1 className="text-gradient font-display text-6xl sm:text-7xl font-extrabold tracking-tight">
              Brydż<span className="text-gradient-primary">Turniej</span>
            </h1>
            <p className="mx-auto max-w-2xl text-lg sm:text-xl text-muted-foreground font-light leading-relaxed">
              Profesjonalny system do zarządzania domowymi i klubowymi turniejami brydżowymi. 
              Twórz pary, przypisuj stoły i ciesz się płynną rozgrywką.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-8">
            <Button 
              size="lg" 
              onClick={() => setModalMode("login")}
              className="w-full sm:w-auto min-w-[200px] text-lg font-semibold h-14"
            >
              <LogIn className="mr-2 h-5 w-5" />
              Zaloguj się
            </Button>
            <Button 
              variant="glass" 
              size="lg" 
              onClick={() => setModalMode("register")}
              className="w-full sm:w-auto min-w-[200px] text-lg font-semibold h-14"
            >
              <UserPlus className="mr-2 h-5 w-5" />
              Utwórz konto
            </Button>
          </div>

          <div className="pt-4">
            <div className="flex items-center gap-4 max-w-sm mx-auto mb-4">
              <div className="h-px flex-1 bg-white/10" />
              <span className="text-xs text-muted-foreground uppercase tracking-widest">lub</span>
              <div className="h-px flex-1 bg-white/10" />
            </div>
            <Link href="/stol">
              <Button
                variant="ghost"
                size="lg"
                className="text-muted-foreground hover:text-foreground text-base"
              >
                <TableProperties className="mr-2 h-5 w-5" />
                Jestem przy stole — dołącz kodem
              </Button>
            </Link>
          </div>
        </motion.div>
      </div>

      {/* Login Modal */}
      <Dialog
        isOpen={modalMode === "login"}
        onClose={() => { setModalMode("none"); setGlobalError(null); }}
        title="Witaj ponownie"
        description="Zaloguj się do swojego konta, aby zarządzać turniejami."
      >
        <form onSubmit={loginForm.handleSubmit(onLogin)} className="space-y-5 mt-4">
          {globalError && (
            <div className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive border border-destructive/20">
              {globalError}
            </div>
          )}
          <div className="space-y-4">
            <Input
              type="email"
              placeholder="Adres email"
              {...loginForm.register("email")}
              error={loginForm.formState.errors.email?.message}
            />
            <Input
              type="password"
              placeholder="Hasło"
              {...loginForm.register("password")}
              error={loginForm.formState.errors.password?.message}
            />
          </div>
          
          <Button type="submit" className="w-full" isLoading={loginMutation.isPending}>
            Zaloguj się
          </Button>

          <p className="text-center text-sm text-muted-foreground mt-4">
            Nie masz konta?{" "}
            <button 
              type="button" 
              onClick={() => { setModalMode("register"); setGlobalError(null); }}
              className="text-primary hover:underline font-medium"
            >
              Zarejestruj się
            </button>
          </p>
        </form>
      </Dialog>

      {/* Register Modal */}
      <Dialog
        isOpen={modalMode === "register"}
        onClose={() => { setModalMode("none"); setGlobalError(null); }}
        title="Rozpocznij przygodę"
        description="Utwórz konto organizatora i prowadź własne turnieje."
      >
        <form onSubmit={registerForm.handleSubmit(onRegister)} className="space-y-5 mt-4">
          {globalError && (
            <div className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive border border-destructive/20">
              {globalError}
            </div>
          )}
          <div className="space-y-4">
            <Input
              placeholder="Imię i nazwisko"
              {...registerForm.register("fullName")}
              error={registerForm.formState.errors.fullName?.message}
            />
            <Input
              placeholder="Nazwa użytkownika"
              {...registerForm.register("username")}
              error={registerForm.formState.errors.username?.message}
            />
            <Input
              type="email"
              placeholder="Adres email"
              {...registerForm.register("email")}
              error={registerForm.formState.errors.email?.message}
            />
            <Input
              type="password"
              placeholder="Hasło (min. 6 znaków)"
              {...registerForm.register("password")}
              error={registerForm.formState.errors.password?.message}
            />
          </div>
          
          <Button type="submit" className="w-full" isLoading={registerMutation.isPending}>
            Utwórz konto
          </Button>

          <p className="text-center text-sm text-muted-foreground mt-4">
            Masz już konto?{" "}
            <button 
              type="button" 
              onClick={() => { setModalMode("login"); setGlobalError(null); }}
              className="text-primary hover:underline font-medium"
            >
              Zaloguj się
            </button>
          </p>
        </form>
      </Dialog>
    </div>
  );
}
