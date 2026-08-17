/**
 * AFIE Navigation Chrome
 *
 * Desktop and mobile navigation in one file because they share:
 *   - the same nav item definitions (PRIMARY_NAV, MGMT_NAV)
 *   - the same active state logic
 *   - the same breaking count badge behaviour
 *   - a single responsibility: navigation chrome
 *
 * The desktop sidebar and mobile tab bar are two expressions of the same
 * navigation system, not two independent components.
 *
 * Exported components:
 *   Sidebar       — persistent left sidebar for desktop (≥768px)
 *   MobileTabBar  — bottom tab bar for mobile (<768px)
 *
 * Blueprint reference: §2.5 — Desktop Navigation Layout
 *                      §2.6 — Mobile Navigation
 */

import { Icons } from '../Icons.jsx';
import { timeAgo } from '../utils.js';

// Navigation item definitions.
// To add a new primary section: add an entry here.
// No other file needs to change.

const PRIMARY_NAV = [
  { id: 'feed',      label: 'Feed',      Icon: Icons.Feed      },
  { id: 'brief',     label: 'Brief',     Icon: Icons.Brief     },
  { id: 'assets',    label: 'Assets',    Icon: Icons.Assets    },
  { id: 'explore',   label: 'Explorer',  Icon: Icons.Explorer  },
  { id: 'archive',   label: 'Archive',   Icon: Icons.Archive   },
  { id: 'workspace', label: 'Workspace', Icon: Icons.Workspace },
];

const MGMT_NAV = [
  { id: 'watch',    label: 'Watchlist',    Icon: Icons.Watch    },
  { id: 'sources',  label: 'Sources',      Icon: Icons.Source   },
  { id: 'ai',       label: 'AI Providers', Icon: Icons.AI       },
  { id: 'notif',    label: 'Alerts',       Icon: Icons.Bell     },
  { id: 'monitor',  label: 'Monitor',      Icon: Icons.Monitor  },
  { id: 'admin',    label: 'Admin',        Icon: Icons.Admin    },
  { id: 'settings', label: 'Settings',     Icon: Icons.Settings },
];

// ─── DESKTOP SIDEBAR ──────────────────────────────────────────────────────────

export function Sidebar({ active, onNav, breakingCount, pipeline }) {
  return (
    <div className="afie-sidebar">
      <div className="sidebar-logo">
        <div className="sidebar-logo-mark">AFIE</div>
        <div className="sidebar-logo-sub">Intelligence Engine v1.0</div>
      </div>

      <nav className="sidebar-nav">
        <div className="sidebar-section">
          {PRIMARY_NAV.map(item => (
            <button
              key={item.id}
              className={`nav-item${active === item.id ? ' active' : ''}`}
              onClick={() => onNav(item.id)}
            >
              <item.Icon />
              <span className="nav-label">{item.label}</span>
              {item.id === 'feed' && breakingCount > 0 && (
                <span className="nav-badge alert">{breakingCount}</span>
              )}
            </button>
          ))}
        </div>

        <div className="sidebar-section">
          {MGMT_NAV.map(item => (
            <button
              key={item.id}
              className={`nav-item${active === item.id ? ' active' : ''}`}
              onClick={() => onNav(item.id)}
            >
              <item.Icon />
              <span className="nav-label">{item.label}</span>
            </button>
          ))}
        </div>
      </nav>

      {pipeline && (
        <div className="sidebar-pipeline">
          <span className="pipeline-label">Last run</span>
          <span className="pipeline-time">{timeAgo(pipeline.lastRun)}</span>
        </div>
      )}
    </div>
  );
}

// ─── MOBILE TAB BAR ───────────────────────────────────────────────────────────

export function MobileTabBar({ active, onNav, breakingCount }) {
  const MOBILE_NAV = [
    { id: 'feed',      label: 'Feed',      Icon: Icons.Feed      },
    { id: 'brief',     label: 'Brief',     Icon: Icons.Brief     },
    { id: 'assets',    label: 'Assets',    Icon: Icons.Assets    },
    { id: 'workspace', label: 'Workspace', Icon: Icons.Workspace },
    { id: 'settings',  label: 'Settings',  Icon: Icons.Settings  },
  ];

  return (
    <nav className="mobile-tabbar">
      {MOBILE_NAV.map(item => (
        <button
          key={item.id}
          className={`tab-item${active === item.id ? ' active' : ''}`}
          onClick={() => onNav(item.id)}
        >
          <item.Icon />
          <span className="tab-label">{item.label}</span>
          {item.id === 'feed' && breakingCount > 0 && (
            <span className="nav-badge alert">{breakingCount}</span>
          )}
        </button>
      ))}
    </nav>
  );
}
