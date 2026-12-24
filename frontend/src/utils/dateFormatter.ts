export function formatConsultationDate(dateString: string | Date): {
  formatted: string;
  relative: string;
  iso: string;
} {
  const d = new Date(dateString);
  if (isNaN(d.getTime())) {
    return { formatted: "Invalid date", relative: "", iso: "" };
  }

  // Target: "10 Oct 2026, 10:21 PM" in user's local timezone
  const day = d.getDate();
  const month = d.toLocaleString("en-US", { month: "short" });
  const year = d.getFullYear();
  const time = d.toLocaleString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  });

  const formatted = `${day} ${month} ${year}, ${time}`;

  // Calculate relative time
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHour = Math.floor(diffMin / 60);
  const diffDays = Math.floor(diffHour / 24);

  let relative = "";
  if (diffSec < 60) {
    relative = "just now";
  } else if (diffMin < 60) {
    relative = `${diffMin} min${diffMin === 1 ? "" : "s"} ago`;
  } else if (diffHour < 24) {
    relative = `${diffHour} hour${diffHour === 1 ? "" : "s"} ago`;
  } else if (diffDays === 1) {
    relative = "yesterday";
  } else if (diffDays < 30) {
    relative = `${diffDays} days ago`;
  } else {
    relative = `${Math.floor(diffDays / 30)} month(s) ago`;
  }

  return {
    formatted,
    relative,
    iso: d.toISOString()
  };
}

export function formatTodayBanner(): string {
  const d = new Date();
  const day = d.getDate();
  const month = d.toLocaleString("en-US", { month: "short" });
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}
