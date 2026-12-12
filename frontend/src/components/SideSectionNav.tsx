import React, { useState } from 'react';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';

export interface SideSectionNavItem<T extends string = string> {
  id: T;
  label: string;
  shortLabel?: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  badge?: number | string;
  activeDot?: boolean;
}

interface SideSectionNavProps<T extends string = string> {
  items: SideSectionNavItem<T>[];
  activeId: T;
  onSelect: (id: T) => void;
  isDark: boolean;
  accentColor: string;
  ariaLabel: string;
}

export function SideSectionNav<T extends string = string>({
  items,
  activeId,
  onSelect,
  isDark,
  accentColor,
  ariaLabel,
}: SideSectionNavProps<T>) {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <nav
      aria-label={ariaLabel}
      className={`${
        collapsed ? 'w-11 px-1' : 'w-[74px] px-1.5'
      } shrink-0 rounded-xl border py-2 flex flex-col justify-between gap-1.5 select-none transition-[width] duration-150 ${
        isDark ? 'bg-[#141619] border-[#24272C]' : 'bg-[#FFFFFF] border-[#E5E7EB]'
      }`}
    >
      <div className="flex flex-col gap-1">
        {items.map((item) => {
          const IconComp = item.icon;
          const isActive = item.id === activeId;
          const displayLabel = item.shortLabel || item.label;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              title={
                item.badge !== undefined ? `${item.label} (${item.badge})` : item.label
              }
              aria-label={item.label}
              aria-current={isActive ? 'page' : undefined}
              style={
                isActive
                  ? {
                      backgroundColor: `${accentColor}16`,
                      color: accentColor,
                      borderColor: `${accentColor}3A`,
                    }
                  : undefined
              }
              className={`relative w-full rounded-lg border flex flex-col items-center justify-center transition-colors cursor-pointer ${
                collapsed ? 'py-2 px-1' : 'py-1.5 px-1 gap-1'
              } ${
                isActive
                  ? ''
                  : isDark
                  ? 'border-transparent text-[#9CA3AF] hover:text-[#F5F5F4] hover:bg-[#1C1F24]'
                  : 'border-transparent text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6]'
              }`}
            >
              {isActive && (
                <span
                  className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r-full"
                  style={{ backgroundColor: accentColor }}
                />
              )}
              <div className="relative flex items-center justify-center">
                <IconComp className="w-4 h-4 shrink-0" />
                {item.activeDot && (
                  <span
                    className="absolute -top-0.5 -right-1 w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: accentColor }}
                  />
                )}
              </div>
              {!collapsed && (
                <span className="text-[10px] font-medium leading-tight text-center truncate w-full">
                  {displayLabel}
                </span>
              )}
              {!collapsed && item.badge !== undefined && Number(item.badge) > 0 && (
                <span
                  className={`text-[9px] font-mono leading-none px-1 py-0.5 rounded ${
                    isActive
                      ? ''
                      : isDark
                      ? 'bg-[#1D2025] text-[#8E9299]'
                      : 'bg-[#F3F4F6] text-[#6B7280]'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => setCollapsed((prev) => !prev)}
        title={collapsed ? 'Expand section labels' : 'Compact icons only'}
        aria-label={collapsed ? 'Expand section labels' : 'Compact icons only'}
        className={`w-full py-1.5 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
          isDark
            ? 'text-[#73767C] hover:text-[#F5F5F4] hover:bg-[#1C1F24]'
            : 'text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6]'
        }`}
      >
        {collapsed ? (
          <PanelLeftOpen className="w-3.5 h-3.5" />
        ) : (
          <PanelLeftClose className="w-3.5 h-3.5" />
        )}
      </button>
    </nav>
  );
}
