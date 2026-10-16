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
    <aside className="flex w-full shrink-0 flex-col border-b md:border-b-0 md:border-r border-white/5 bg-card/40 backdrop-blur-xl md:sticky md:top-0 md:h-screen md:w-72">
      <div className="flex h-16 md:h-20 items-center justify-between gap-2 px-4 md:px-8 border-b border-white/5">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 md:h-10 md:w-10 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-cyan-500 shadow-lg shadow-primary/20">
            <Swords className="h-5 w-5 text-white" />
          </div>
          <span className="font-display text-lg md:text-xl font-bold tracking-tight text-white">BrydżTurniej</span>
        </div>
        <div className="flex items-center gap-2 md:hidden">
          <LangSwitcher compact />
          <button onClick={handleLogout} disabled={logoutMutation.isPending} aria-label={t("nav.logout")} className="p-2 rounded-lg text-muted-foreground hover:text-destructive">
            <LogOut className="h-5 w-5" />
          </button>
        </div>
      </div>

      <nav aria-label={t("nav.menu")} className="md:flex-1 md:overflow-y-auto py-2 px-2 md:py-8 md:px-4">
        <div className="grid grid-cols-4 gap-1 md:block md:space-y-1">
          <p className="hidden md:block px-4 text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-4">
            {t("nav.menu")}
          </p>
          {navItems.map((item) => {
            const isActive = location === item.href || (item.href !== "/" && location.startsWith(item.href));
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "group flex flex-col md:flex-row items-center gap-1 md:gap-3 rounded-xl px-1 py-2 md:px-4 md:py-3 text-[11px] md:text-sm font-medium transition-all duration-200",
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
      </nav>

      <div className="hidden md:block border-t border-white/5 p-4 space-y-3">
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
    </aside>
  );
}
