import { motion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import { C, FONT_DATA, FONT_DISPLAY } from "../theme.js";

export function StatTile({
  icon: Icon,
  label,
  value,
  sublabel,
  accent = C.brand,
}: {
  icon: LucideIcon;
  label: string;
  value: string | number;
  sublabel: string;
  accent?: string;
}) {
  return (
    <div
      className="p-5 flex-1 min-w-[200px] glass-panel transition-transform duration-200 hover:-translate-y-0.5"
      onMouseEnter={(e) => (e.currentTarget.style.borderColor = `${accent}66`)}
      onMouseLeave={(e) => (e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.08)")}
    >
      <div className="flex items-center justify-between mb-3">
        <div
          className="w-9 h-9 rounded-lg flex items-center justify-center"
          style={{ background: `${accent}18`, border: `1px solid ${accent}44` }}
        >
          <Icon size={16} color={accent} />
        </div>
      </div>
      <motion.div
        key={String(value)}
        initial={{ opacity: 0.4 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.3 }}
        className="text-3xl font-bold"
        style={{ fontFamily: FONT_DISPLAY, color: C.text }}
      >
        {value}
      </motion.div>
      <div className="text-sm mt-1" style={{ color: C.dim, fontFamily: FONT_DATA }}>
        {label}
      </div>
      <div className="text-xs mt-0.5" style={{ color: C.faint, fontFamily: FONT_DATA }}>
        {sublabel}
      </div>
    </div>
  );
}
