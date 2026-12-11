import { BarChart3, Boxes, Brain, Image as ImageIcon, IndianRupee, Megaphone, PenLine, ScanSearch, Telescope } from "lucide-react";

export const AGENT_ICONS: Record<string, typeof Brain> = {
  "brand-health-audit": ScanSearch,
  "product-intelligence": Brain,
  "content-listing": PenLine,
  "creative-intelligence": ImageIcon,
  "market-research": Telescope,
  "pricing-intelligence": IndianRupee,
  "inventory-management": Boxes,
  "ads-performance": Megaphone,
  "marketplace-performance": BarChart3,
};

export const DEFAULT_AGENT_ICON = Brain;
