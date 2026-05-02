import { Link, useLocation } from "wouter";
import { Trophy, Users, LogOut, Swords, LayoutDashboard, TableProperties } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useLogout } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { LangSwitcher } from "./lang-switcher";

export function Sidebar() {
  const [location] = useLocation();
  const { user } = useAuth();
  const logoutMutation = useLogout();
  const queryClient = useQueryClient();
  const { t } = useI18n();

  const handleLogout = () => {
    logoutMutation.mutate(undefined, {
      onSuccess: () => {
        queryClient.clear();
        window.location.href = "/";
      }
    });
  };

  const navItems = [
    { href: "/home", label: t("nav.home"), icon: LayoutDashboard },
    { href: "/tournaments", label: t("nav.tournaments"), icon: Trophy },
    { href: "/players", label: t("nav.players"), icon: Users },
    { href: "/stol", label: t("nav.table"), icon: TableProperties },
  ];

  return (
    <div className="flex h-screen w-72 flex-col border-r border-white/5 bg-card/40 backdrop-blur-xl">
      <div className="flex h-20 items-center px-8 border-b border-white/5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-cyan-500 shadow-lg shadow-primary/20">
            <Swords className="h-5 w-5 text-white" />
          </div>
          <span className="font-display text-xl font-bold tracking-tight text-white">BrydżTurniej</span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-8 px-4">
        <div className="space-y-1">
          <p className="px-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-4">
            {t("nav.menu")}
          </p>
          {navItems.map((item) => {
            const isActive = location === item.href || (item.href !== "/" && location.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "group flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition-all duration-200",
                  isActive
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:bg-white/5 hover:text-foreground"
                )}
              >
                <item.icon className={cn("h-5 w-5", isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground")} />
                {item.label}
              </Link>
            );
          })}
        </div>
      </div>

      <div className="border-t border-white/5 p-4 space-y-3">
        <LangSwitcher />
        <div className="flex items-center gap-3 rounded-xl bg-white/5 p-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-slate-700 to-slate-600 text-sm font-bold text-white border border-white/10">
            {user?.fullName.charAt(0).toUpperCase()}
          </div>
          <div className="flex flex-col overflow-hidden">
            <span className="truncate text-sm font-medium text-foreground">{user?.fullName}</span>
            <span className="truncate text-xs text-muted-foreground">{user?.email}</span>
          </div>
        </div>
        <button
          onClick={handleLogout}
          disabled={logoutMutation.isPending}
          className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-muted-foreground transition-all duration-200 hover:bg-destructive/10 hover:text-destructive"
        >
          <LogOut className="h-5 w-5" />
          {t("nav.logout")}
        </button>
      </div>
    </div>
  );
}
