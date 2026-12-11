import { BarChart3, Boxes, Brain, Image as ImageIcon, IndianRupee, PenLine, ScanSearch, Telescope } from "lucide-react";

export const AGENT_ICONS: Record<string, typeof Brain> = {
  "brand-health-audit": ScanSearch,
  "product-intelligence": Brain,
  "content-listing": PenLine,
  "creative-intelligence": ImageIcon,
  "market-research": Telescope,
  "pricing-intelligence": IndianRupee,
  "inventory-management": Boxes,
  "marketplace-performance": BarChart3,
};

export const DEFAULT_AGENT_ICON = Brain;
