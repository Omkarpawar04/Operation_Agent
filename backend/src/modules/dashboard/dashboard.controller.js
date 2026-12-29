
import { getDashboardStats } from "./dashboard.service.js";

export const getDashboard = async (req, res) => {
  try {
    const stats = await getDashboardStats(req.user);

    res.status(200).json({
      success: true,
      message: "Dashboard data retrieved successfully.",
      data: stats,
    });
  } catch (error) {
    console.error("Dashboard error:", error);

    res.status(500).json({
      success: false,
      message: "Unable to retrieve dashboard data.",
    });
  }
};
