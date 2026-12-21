import React, { useState } from 'react';
import {
  Bell,
  BellRing,
  CalendarDays,
  CheckCheck,
  Image as ImageIcon,
  Megaphone,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { FamilyNotification, TabKey } from '../types';
import { getRelativeTimeID } from '../lib/dates';

interface NotificationDrawerProps {
  open: boolean;
  onClose: () => void;
  notifications: FamilyNotification[];
  lastReadAt: number;
  onMarkAllRead: () => void;
  onNavigate: (tab: TabKey) => void;
}

export const NotificationDrawer: React.FC<NotificationDrawerProps> = ({
  open,
  onClose,
  notifications,
  lastReadAt,
  onMarkAllRead,
  onNavigate,
}) => {
  const [pushStatus, setPushStatus] = useState<'default' | 'granted' | 'denied'>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );

  if (!open) return null;

  const requestBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    const perm = await Notification.requestPermission();
    setPushStatus(perm);
  };

  const renderIcon = (type: FamilyNotification['type']) => {
    if (type === 'event') return <CalendarDays className="h-4 w-4 text-[#1B4332]" />;
    if (type === 'photo') return <ImageIcon className="h-4 w-4 text-[#1B4332]" />;
    if (type === 'request' || type === 'approved' || type === 'rejected') {
      return <ShieldCheck className="h-4 w-4 text-[#8E6429]" />;
    }
    return <Megaphone className="h-4 w-4 text-[#1B4332]" />;
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-label="Notifikasi keluarga"
        className="relative z-10 flex h-full w-full max-w-md flex-col bg-white border-l border-[#E2DED4] shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-[#E2DED4] px-6 py-4">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[#1B4332]" />
            <h2 className="font-display text-lg font-semibold text-[#17211C]">Notifikasi Real-Time</h2>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#1B4332] hover:bg-[#E7EFEA] cursor-pointer"
            >
              <CheckCheck className="h-3.5 w-3.5" />
              <span>Tandai dibaca</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-[#526058] hover:bg-[#EFECE4] cursor-pointer"
              aria-label="Tutup notifikasi"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {typeof Notification !== 'undefined' && pushStatus === 'default' && (
          <div className="border-b border-[#E2DED4] bg-[#FBFAF7] px-6 py-3 flex items-center justify-between gap-3">
            <p className="text-xs text-[#526058]">Aktifkan pemberitahuan perangkat untuk kabar mendesak.</p>
            <button
              type="button"
              onClick={requestBrowserNotifications}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#1B4332]/25 bg-white px-3 py-1.5 text-xs font-medium text-[#1B4332] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BellRing className="h-3.5 w-3.5" />
              <span>Aktifkan</span>
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto divide-y divide-[#EFECE4]">
          {notifications.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#526058]">
              Belum ada notifikasi baru.
            </div>
          ) : (
            notifications.map((n) => {
              const millis = n.createdAt?.toMillis?.() ?? 0;
              const unread = millis > lastReadAt;
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => {
                    const tab = (['tree', 'members', 'gallery', 'calendar', 'chat', 'board'].includes(n.relatedTab)
                      ? n.relatedTab
                      : 'tree') as TabKey;
                    onNavigate(tab);
                    onClose();
                  }}
                  className={`flex w-full items-start gap-3 px-6 py-4 text-left transition-colors hover:bg-[#FBFAF7] cursor-pointer ${
                    unread ? 'bg-[#E7EFEA]/35' : ''
                  }`}
                >
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F6F5F0]">
                    {renderIcon(n.type)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-[#17211C]">{n.title}</p>
                    <p className="mt-0.5 text-xs text-[#526058] leading-relaxed">{n.body}</p>
                    <p className="mt-1.5 text-[11px] text-[#526058]">
                      {getRelativeTimeID(n.createdAt?.toDate ? n.createdAt.toDate() : null)}
                      {unread ? ' · Baru' : ''}
                    </p>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
};
