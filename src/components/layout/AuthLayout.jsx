import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Navbar } from './Navbar';
import { Sidebar } from './Sidebar';

// `footer`: a bar that stays at the bottom of the window, on short and long pages alike.
export const AuthLayout = ({ children, title = 'Dashboard', breadcrumb, footer }) => {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="min-h-screen bg-brand-bg">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggle={() => setSidebarCollapsed(!sidebarCollapsed)}
        mobileOpen={mobileMenuOpen}
        onMobileClose={() => setMobileMenuOpen(false)}
      />
      {mobileMenuOpen && (
        <button
          type="button"
          aria-label="Close menu"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden fixed inset-0 z-40 bg-black/40"
        />
      )}
      <div className={`
        transition-all duration-300
        ${sidebarCollapsed ? 'lg:ml-20' : 'lg:ml-60'}
        ${footer ? 'flex min-h-screen flex-col' : ''}
      `}>
        <Navbar
          title={title}
          breadcrumb={breadcrumb}
          onMenuToggle={() => setMobileMenuOpen(!mobileMenuOpen)}
        />
        <main className={footer ? 'flex-1 p-4 pb-3 lg:p-6 lg:pb-3' : 'p-4 lg:p-6 pb-6 lg:pb-6'}>
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.3 }}
          >
            {children}
          </motion.div>
        </main>
        {footer && (
          <div className="sticky bottom-0 z-20 flex flex-col-reverse gap-2 border-t border-gray-100 bg-white/95 px-4 py-2.5 backdrop-blur-sm sm:flex-row sm:justify-end lg:px-8">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

export default AuthLayout;
