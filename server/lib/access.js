// Admins can access every lead.
// Managers can access all leads within their team.
// Members can access their own and unassigned team leads.

export function leadScope(user) {
  if (user.role === 'admin') {
    return {
      where: '1 = 1',
      params: []
    };
  }

  if (user.role === 'manager') {
    return {
      where: 'leads.team = ?',
      params: [user.team]
    };
  }

  if (user.role === 'member') {
    return {
      where: 'leads.team = ? AND (leads.owner_id = ? OR leads.owner_id IS NULL)',
      params: [user.team, user.id]
    };
  }

  return {
    where: '1 = 0',
    params: []
  };
}
