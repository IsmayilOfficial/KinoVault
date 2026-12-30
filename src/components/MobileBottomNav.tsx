import { Bookmark, Clock, Compass, Film, Home } from 'lucide-react';
import type { NavSection } from './Navbar';

interface MobileBottomNavProps {
  activeSection: NavSection;
  isPrimaryAdmin: boolean;
  openIssuesCount: number;
  onNavigate: (section: NavSection) => void;
}

export function MobileBottomNav({
  activeSection,
  isPrimaryAdmin,
  openIssuesCount,
  onNavigate,
}: MobileBottomNavProps) {
  const items: { id: NavSection; label: string; icon: typeof Home; badge?: number }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'browse', label: 'Browse', icon: Compass },
    { id: 'watchlist', label: 'My List', icon: Bookmark },
    { id: 'history', label: 'History', icon: Clock },
  ];

  if (isPrimaryAdmin) {
    items.push({ id: 'admin', label: 'Admin', icon: Film, badge: openIssuesCount });
  }

  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#0B0D12]/95 backdrop-blur-md border-t border-white/10 pb-[env(safe-area-inset-bottom)]"
    >
      <div className="flex items-stretch justify-around px-1 py-1.5">
        {items.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-lg text-[10px] font-medium transition-colors ${
                active ? 'text-[#E50914]' : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              <span className="relative">
                <Icon className="w-5 h-5" aria-hidden="true" />
                {item.badge && item.badge > 0 ? (
                  <span className="absolute -top-1 -right-2 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[#E50914] text-white font-mono-code text-[9px] font-bold flex items-center justify-center leading-none">
                    {item.badge > 9 ? '9+' : item.badge}
                  </span>
                ) : null}
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
