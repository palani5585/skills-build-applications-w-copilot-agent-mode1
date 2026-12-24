import mongoose from 'mongoose';
import { Activity, Team, User, Workout } from '../models/index.js';

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function isObjectId(value: unknown): value is string {
  return typeof value === 'string' && mongoose.Types.ObjectId.isValid(value);
}

export async function listActivities() {
  return Activity.find().lean();
}

export async function createActivity(_input: unknown) {
  const input = _input as { userId?: unknown; teamId?: unknown; type?: unknown; minutes?: unknown } | null;
  if (!input || !isObjectId(input.userId) || !isObjectId(input.teamId)) {
    throw httpError(400, 'A valid userId and teamId are required');
  }
  if (typeof input.type !== 'string' || !input.type.trim()) {
    throw httpError(400, 'A valid activity type is required');
  }
  if (typeof input.minutes !== 'number' || !Number.isFinite(input.minutes) || input.minutes < 1) {
    throw httpError(400, 'Minutes must be a positive number');
  }
  const [user, team] = await Promise.all([
    User.findById(input.userId).lean(),
    Team.findById(input.teamId).lean(),
  ]);
  if (!user || !team) throw httpError(404, 'User or team not found');

  const occurredAt = new Date();
  const activity = await Activity.create({
    user: input.userId,
    team: input.teamId,
    type: input.type.trim(),
    minutes: input.minutes,
    points: input.minutes,
    occurredAt,
  });
  return activity.toJSON();
}

export async function listTeams() {
  return Team.find().lean();
}

export async function createTeam(_input: unknown) {
  const input = _input as { name?: unknown; mascot?: unknown; members?: unknown } | null;
  if (!input || typeof input.name !== 'string' || !input.name.trim()) {
    throw httpError(400, 'Team name is required');
  }
  if (typeof input.mascot !== 'string' || !input.mascot.trim()) {
    throw httpError(400, 'Team mascot is required');
  }
  const memberIds = input.members ?? [];
  if (!Array.isArray(memberIds) || memberIds.some((member) => !isObjectId(member))) {
    throw httpError(400, 'Team members must contain valid user IDs');
  }
  if (memberIds.length > 0) {
    const memberCount = await User.countDocuments({ _id: { $in: memberIds } });
    if (memberCount !== memberIds.length) throw httpError(404, 'One or more team members were not found');
  }
  return Team.create({ name: input.name.trim(), mascot: input.mascot.trim(), members: memberIds });
}

export async function getLeaderboard() {
  const totals = await Activity.aggregate([
    { $group: { _id: '$team', totalPoints: { $sum: '$points' } } },
  ]);
  const teamIds = totals.map((entry) => entry._id);
  const teams = await Team.find({ _id: { $in: teamIds } }).lean();
  const teamsById = new Map(teams.map((team) => [team._id.toString(), team]));
  return totals
    .map((entry) => ({
      teamName: teamsById.get(entry._id.toString())?.name ?? 'Unknown team',
      totalPoints: entry.totalPoints,
    }))
    .sort((left, right) => right.totalPoints - left.totalPoints || left.teamName.localeCompare(right.teamName))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export async function suggestWorkouts(_userEmail: string) {
  const email = decodeURIComponent(_userEmail).toLowerCase();
  const user = await User.findOne({ email }).lean();
  if (!user) throw httpError(404, 'User not found');

  const recentActivity = await Activity.findOne({ user: user._id }).sort({ occurredAt: -1 }).lean();
  const activityType = recentActivity?.type?.toLowerCase();
  const goal = user.fitnessGoal.toLowerCase();
  const focus =
    goal.includes('strength') || activityType?.includes('strength') ? 'strength' :
    goal.includes('mobility') || activityType?.includes('walk') ? 'mobility' :
    'endurance';

  const workouts = await Workout.find({}).lean();
  const matched = workouts.find((workout) => workout.focus.toLowerCase() === focus)
    ?? workouts.find((workout) => workout.focus.toLowerCase() === 'endurance')
    ?? workouts[0];
  if (!matched) return [];

  const reason = recentActivity
    ? `Based on your recent ${recentActivity.type} activity and ${goal} goal`
    : `Based on your ${goal} goal`;
  return [{ ...matched, reason }];
}

export { User };
