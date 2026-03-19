import { useState } from "react";
import { useLocation } from "wouter";
import { motion } from "framer-motion";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useLogin, useRegister, getGetMeQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Swords, LogIn, UserPlus, TableProperties, Trophy } from "lucide-react";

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
  role: z.enum(["organizer", "player"]),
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
  const registerForm = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
    defaultValues: { role: "organizer" },
  });

  const openRegister = (role: "organizer" | "player") => {
    registerForm.reset({ role });
    setGlobalError(null);
    setModalMode("register");
  };

  const openLogin = () => {
    loginForm.reset();
    setGlobalError(null);
    setModalMode("login");
  };

  const onLogin = (data: LoginForm) => {
    setGlobalError(null);
    loginMutation.mutate(
      { data },
      {
        onSuccess: (resp) => {
          queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
          setLocation(resp.user.role === "player" ? "/stol" : "/tournaments");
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
        onSuccess: (resp) => {
          queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() });
          setLocation(resp.user.role === "player" ? "/stol" : "/tournaments");
        },
        onError: (err: any) => {
          setGlobalError(err.error || "Wystąpił błąd podczas rejestracji");
        },
      }
    );
  };

  const selectedRole = registerForm.watch("role");

  return (
    <div className="relative min-h-screen overflow-hidden flex flex-col items-center justify-center">
      <div className="absolute inset-0 z-0">
        <img
          src={`${import.meta.env.BASE_URL}images/hero-bg.png`}
          alt="Abstract bridge background"
          className="w-full h-full object-cover opacity-80 mix-blend-screen"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-background/40 via-background/80 to-background" />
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-2xl mx-auto pt-6">
            <div className="glass-panel rounded-2xl p-6 text-left border border-white/10 hover:border-primary/30 transition-all duration-300 cursor-pointer group"
              onClick={() => openRegister("organizer")}
            >
              <div className="h-12 w-12 rounded-xl bg-primary/20 border border-primary/30 flex items-center justify-center mb-4 group-hover:bg-primary/30 transition-colors">
                <Trophy className="h-6 w-6 text-primary" />
              </div>
              <h3 className="font-bold text-lg text-foreground mb-1">Jestem organizatorem</h3>
              <p className="text-sm text-muted-foreground mb-4">Tworzę turnieje, zarządzam stołami i przypisuję graczy.</p>
              <Button size="sm" className="w-full">
                <UserPlus className="mr-2 h-4 w-4" />
                Utwórz konto
              </Button>
            </div>

            <div className="glass-panel rounded-2xl p-6 text-left border border-white/10 hover:border-cyan-500/30 transition-all duration-300 cursor-pointer group"
              onClick={() => openRegister("player")}
            >
              <div className="h-12 w-12 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center mb-4 group-hover:bg-cyan-500/30 transition-colors">
                <TableProperties className="h-6 w-6 text-cyan-400" />
              </div>
              <h3 className="font-bold text-lg text-foreground mb-1">Jestem przy stole</h3>
              <p className="text-sm text-muted-foreground mb-4">Dołączam do turnieju kodem — chcę zobaczyć kto siedzi przy moim stole.</p>
              <Button size="sm" variant="secondary" className="w-full">
                <TableProperties className="mr-2 h-4 w-4" />
                Dołącz kodem
              </Button>
            </div>
          </div>

          <div className="flex items-center gap-4 max-w-xs mx-auto">
            <div className="h-px flex-1 bg-white/10" />
            <span className="text-xs text-muted-foreground uppercase tracking-widest">mam już konto</span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          <Button variant="ghost" size="lg" onClick={openLogin} className="text-muted-foreground hover:text-foreground">
            <LogIn className="mr-2 h-5 w-5" />
            Zaloguj się
          </Button>
        </motion.div>
      </div>

      {/* Login Modal */}
      <Dialog
        isOpen={modalMode === "login"}
        onClose={() => { setModalMode("none"); setGlobalError(null); }}
        title="Witaj ponownie"
        description="Zaloguj się do swojego konta."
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
              onClick={() => openRegister("organizer")}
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
        title="Utwórz konto"
        description="Wybierz swoją rolę i wypełnij dane."
      >
        <form onSubmit={registerForm.handleSubmit(onRegister)} className="space-y-5 mt-4">
          {globalError && (
            <div className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive border border-destructive/20">
              {globalError}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => registerForm.setValue("role", "organizer")}
              className={`rounded-xl border p-3 text-left transition-all duration-200 ${
                selectedRole === "organizer"
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-white/10 bg-secondary/30 text-muted-foreground hover:border-white/20"
              }`}
            >
              <Trophy className="h-5 w-5 mb-1.5" />
              <div className="text-sm font-semibold">Organizator</div>
              <div className="text-xs opacity-70">Tworzę turnieje</div>
            </button>
            <button
              type="button"
              onClick={() => registerForm.setValue("role", "player")}
              className={`rounded-xl border p-3 text-left transition-all duration-200 ${
                selectedRole === "player"
                  ? "border-cyan-500 bg-cyan-500/10 text-foreground"
                  : "border-white/10 bg-secondary/30 text-muted-foreground hover:border-white/20"
              }`}
            >
              <TableProperties className="h-5 w-5 mb-1.5" />
              <div className="text-sm font-semibold">Gracz</div>
              <div className="text-xs opacity-70">Dołączam kodem</div>
            </button>
          </div>

          <div className="space-y-4 pt-1">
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
            {selectedRole === "player" ? "Utwórz konto gracza" : "Utwórz konto organizatora"}
          </Button>

          <p className="text-center text-sm text-muted-foreground mt-4">
            Masz już konto?{" "}
            <button
              type="button"
              onClick={openLogin}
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
