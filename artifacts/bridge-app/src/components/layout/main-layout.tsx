import { Sidebar } from "./sidebar";
import { motion } from "framer-motion";

export function MainLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen min-w-0 flex-col md:flex-row bg-background text-foreground">
      <Sidebar />
      <main className="min-w-0 flex-1 overflow-y-auto">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="mx-auto w-full min-w-0 max-w-6xl p-4 md:p-8 lg:p-12"
        >
          {children}
        </motion.div>
      </main>
    </div>
  );
}
