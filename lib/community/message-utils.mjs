export function toggleReaction(message, emoji, userId) {
  const reactions = (message.reactions || []).map((reaction) => ({
    ...reaction,
    userIds: [...(reaction.userIds || [])],
  }));
  const index = reactions.findIndex((reaction) => reaction.emoji === emoji);

  if (index === -1) {
    reactions.push({ emoji, userIds: [userId] });
  } else {
    const users = reactions[index].userIds;
    reactions[index] = {
      ...reactions[index],
      userIds: users.includes(userId)
        ? users.filter((id) => id !== userId)
        : [...users, userId],
    };
    if (reactions[index].userIds.length === 0) reactions.splice(index, 1);
  }

  return { ...message, reactions };
}

export function addReply(message, reply) {
  return { ...message, replies: [...(message.replies || []), reply] };
}

export function togglePinned(message) {
  return { ...message, pinned: !message.pinned };
}

export function canDeleteCommunityMessage({ currentUserRole, currentUserName, messageAuthor }) {
  if (currentUserRole === "Teacher" || currentUserRole === "Moderator" || currentUserRole === "Admin") return true;
  return Boolean(currentUserName && currentUserName === messageAuthor);
}
