
import {
  createTeam,
  getAllTeams,
  getTeamById,
  addTeamMember,
  removeTeamMember,
  assignTeamLeader,
} from "./team.service.js";

export const create = async (req, res) => {
  try {
    const team = await createTeam(req.body, req.user);

    return res.status(201).json({
      success: true,
      message: "Team created successfully.",
      data: team,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

export const getAll = async (req, res) => {
  try {
    const teams = await getAllTeams(req.user);

    return res.status(200).json({
      success: true,
      count: teams.length,
      data: teams,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to fetch teams.",
    });
  }
};

export const getById = async (req, res) => {
  try {
    const team = await getTeamById(req.params.id, req.user);

    return res.status(200).json({
      success: true,
      data: team,
    });
  } catch (error) {
    const statusCode = error.message === "Team not found." ? 404 : 500;

    return res.status(statusCode).json({
      success: false,
      message: error.message,
    });
  }
};

export const addMember = async (req, res) => {
  try {
    const member = await addTeamMember(
      req.params.id,
      req.body.employeeId,
      req.user
    );

    return res.status(201).json({
      success: true,
      message: "Employee added to team successfully.",
      data: member,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

export const removeMember = async (req, res) => {
  try {
    const result = await removeTeamMember(
      req.params.id,
      req.params.employeeId,
      req.user
    );

    return res.status(200).json({
      success: true,
      ...result,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};

export const assignLeader = async (req, res) => {
  try {
    const leader = await assignTeamLeader(
      req.params.id,
      req.body.employeeId,
      req.user
    );

    return res.status(200).json({
      success: true,
      message: "Team leader assigned successfully.",
      data: leader,
    });
  } catch (error) {
    return res.status(400).json({
      success: false,
      message: error.message,
    });
  }
};
