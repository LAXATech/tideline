export function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function normalizeTimeInput(rawTime: string): string {
  const match = /^(\d{2}:\d{2})/.exec(rawTime.trim());
  return match ? match[1] : '06:30';
}

export function formatTripDateTime(fishingDate: string, fishingTime: string): string {
  let datePart = fishingDate.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
    const [y, m, d] = datePart.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    datePart = dt.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
  }

  let timePart = fishingTime.trim();
  const timeMatch = /^(\d{2}):(\d{2})/.exec(timePart);
  if (timeMatch) {
    const hh = Number(timeMatch[1]);
    const mm = Number(timeMatch[2]);
    const suffix = hh >= 12 ? 'PM' : 'AM';
    const hour12 = hh % 12 || 12;
    timePart = `${hour12}:${String(mm).padStart(2, '0')} ${suffix}`;
  }

  if (datePart && timePart) return `${datePart} · ${timePart}`;
  return datePart || timePart || 'Flexible';
}

export function getPostStatus(fishingDate: string, fishingTime: string): 'Upcoming' | 'Completed' {
  const cleanDate = fishingDate.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    return 'Upcoming';
  }
  const [y, m, d] = cleanDate.split('-').map(Number);
  let hh = 23;
  let mm = 59;
  const timeMatch = /^(\d{2}):(\d{2})/.exec(fishingTime.trim());
  if (timeMatch) {
    hh = Number(timeMatch[1]);
    mm = Number(timeMatch[2]);
  }
  const scheduledAt = new Date(y, m - 1, d, hh, mm, 0, 0);
  return scheduledAt.getTime() < Date.now() ? 'Completed' : 'Upcoming';
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}
