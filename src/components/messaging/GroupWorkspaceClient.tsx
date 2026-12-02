'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Paperclip,
  RefreshCw,
  Plus,
  Eye,
  EyeOff,
  Search,
  Download,
  Film,
  Send,
  Lock,
  CornerUpLeft,
  X,
} from 'lucide-react';
import { createBrowserSupabaseClient } from '@/lib/supabase/client';
import { NativeDialog } from '@/components/ui/NativeDialog';
import { TimeAgo } from '@/components/ui/TimeAgo';
import { SafeMessageBody } from '@/components/messaging/SafeMessageBody';
import { IssuePriorityGlyph, IssueStatusGlyph } from '@/components/issues/IssueGlyphs';
import type {
  AttachmentDTO,
  GroupSummaryDTO,
  PublicMemberDTO,
  ReadReceiptDTO,
  ThreadMessageDTO,
  TicketDTO,
  TicketPriority,
  TicketStatus,
  UserRole,
} from '@/lib/data/types';

interface GroupWorkspaceClientProps {
  viewerId: string;
  viewerRole: UserRole;
  initialGroup: GroupSummaryDTO;
  initialMembers: PublicMemberDTO[];
  initialTickets: TicketDTO[];
  initialMessages: ThreadMessageDTO[];
  initialReadReceipts?: ReadReceiptDTO[];
  initialTicketId?: string;
  adminActionsSlot?: React.ReactNode;
}

const ROLE_LABEL: Record<UserRole, string> = {
  admin: 'Admin',
  employee: 'Team',
  client: 'Client',
};

const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  waiting_client: 'Waiting on client',
  resolved: 'Resolved',
};

const TICKET_STATUS_STYLE: Record<TicketStatus, string> = {
  open: 'bg-[#fdf8eb] text-[#8a6216]',
  in_progress: 'bg-[#fef9ec] text-[#92400e]',
  waiting_client: 'bg-[#f1f0ec] text-[#4b5059]',
  resolved: 'bg-[#f0fdf4] text-[#15803d]',
};

const ATTACHMENT_ACCEPT =
  'image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime,video/x-msvideo,.png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov,.avi,.pdf,.txt,.csv,.zip,.json';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getCalendarDayKey(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatDayDividerLabel(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  const key = getCalendarDayKey(isoDate);
  if (key === getCalendarDayKey(today.toISOString())) return 'Today';
  if (key === getCalendarDayKey(yesterday.toISOString())) return 'Yesterday';
  return new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric',
  }).format(date);
}

function shouldCollapseWithPrevious(
  prev: ThreadMessageDTO | undefined,
  curr: ThreadMessageDTO
): boolean {
  if (!prev) return false;
  if (prev.senderId !== curr.senderId) return false;
  if (prev.isInternal !== curr.isInternal) return false;
  if (prev.ticketId !== curr.ticketId) return false;
  if (getCalendarDayKey(prev.createdAt) !== getCalendarDayKey(curr.createdAt)) return false;
  const delta = new Date(curr.createdAt).getTime() - new Date(prev.createdAt).getTime();
  return delta >= 0 && delta <= 5 * 60 * 1000;
}

export function GroupWorkspaceClient({
  viewerId,
  viewerRole,
  initialGroup,
  initialMembers,
  initialTickets,
  initialMessages,
  initialReadReceipts = [],
  initialTicketId,
  adminActionsSlot,
}: GroupWorkspaceClientProps) {
  const [group, setGroup] = useState<GroupSummaryDTO>(initialGroup);
  const [members, setMembers] = useState<PublicMemberDTO[]>(initialMembers);
  const [tickets, setTickets] = useState<TicketDTO[]>(initialTickets);
  const [messages, setMessages] = useState<ThreadMessageDTO[]>(initialMessages);
  const [readReceipts, setReadReceipts] =
    useState<ReadReceiptDTO[]>(initialReadReceipts);

  const validInitialTicket =
    initialTicketId && initialTickets.some((t) => t.id === initialTicketId)
      ? initialTicketId
      : 'all';

  const [selectedTicketId, setSelectedTicketId] = useState<string | 'all'>(
    validInitialTicket
  );
  const [threadSearch, setThreadSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [viewTab, setViewTab] = useState<'thread' | 'tickets' | 'members'>('thread');
  const [previewAsClient, setPreviewAsClient] = useState(false);

  // Composer state
  const [replyText, setReplyText] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [replyTarget, setReplyTarget] = useState<ThreadMessageDTO | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<AttachmentDTO[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [composerError, setComposerError] = useState('');

  // New ticket modal state
  const [ticketModalOpen, setTicketModalOpen] = useState(false);
  const [ticketTitle, setTicketTitle] = useState('');
  const [ticketPriority, setTicketPriority] = useState<TicketPriority>('normal');
  const [ticketBody, setTicketBody] = useState('');
  const [ticketAttachments, setTicketAttachments] = useState<AttachmentDTO[]>([]);
  const [ticketUploading, setTicketUploading] = useState(false);
  const [ticketError, setTicketError] = useState('');
  const [creatingTicket, setCreatingTicket] = useState(false);

  const [refreshing, setRefreshing] = useState(false);
  const [liveStatusText, setLiveStatusText] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const ticketFileInputRef = useRef<HTMLInputElement>(null);
  const replyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const feedEndRef = useRef<HTMLDivElement>(null);
  const realtimeTimerRef = useRef<number | null>(null);
  const recentSentIdsRef = useRef<Set<string>>(new Set());
  const replyInputId = useId();
  const threadSearchId = useId();
  const ticketTitleId = useId();
  const ticketBodyId = useId();

  const canUseInternalNotes =
    (viewerRole === 'admin' || viewerRole === 'employee') && !previewAsClient;

  const draftStorageKey = `adzoho:draft:${group.id}:${selectedTicketId}`;

  const readDraftFromStorage = useCallback((key: string): string => {
    try {
      return window.sessionStorage.getItem(key) ?? '';
    } catch {
      return '';
    }
  }, []);

  const writeDraftToStorage = useCallback((key: string, value: string) => {
    try {
      if (value) {
        window.sessionStorage.setItem(key, value);
      } else {
        window.sessionStorage.removeItem(key);
      }
    } catch {
      // Ignore storage quota or private-mode restrictions
    }
  }, []);

  const handleSelectTicket = useCallback(
    (nextTicketId: string | 'all') => {
      setSelectedTicketId(nextTicketId);
      const nextKey = `adzoho:draft:${group.id}:${nextTicketId}`;
      setReplyText(readDraftFromStorage(nextKey));
      setComposerError('');
    },
    [group.id, readDraftFromStorage]
  );

  useEffect(() => {
    const initialKey = `adzoho:draft:${group.id}:${validInitialTicket}`;
    const timer = window.setTimeout(() => {
      const saved = readDraftFromStorage(initialKey);
      if (saved) {
        setReplyText((prev) => prev || saved);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [group.id, validInitialTicket, readDraftFromStorage]);

  const scrollToLatest = useCallback((behavior: ScrollBehavior = 'auto') => {
    feedEndRef.current?.scrollIntoView({ behavior, block: 'end' });
  }, []);

  useEffect(() => {
    if (viewTab === 'thread') {
      scrollToLatest('auto');
    }
  }, [group.id, viewTab, scrollToLatest]);

  const teamMembers = useMemo(
    () => members.filter((m) => m.role === 'employee' && m.status === 'active'),
    [members]
  );

  const readReceiptByUserId = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of readReceipts) {
      map.set(r.userId, r.lastReadAt);
    }
    return map;
  }, [readReceipts]);

  const refreshWorkspace = useCallback(async () => {
    setRefreshing(true);
    try {
      const res = await fetch(`/api/groups/${group.id}/messages`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.group) setGroup(data.group);
      if (Array.isArray(data.members)) setMembers(data.members);
      if (Array.isArray(data.tickets)) setTickets(data.tickets);
      if (Array.isArray(data.messages)) setMessages(data.messages);
      if (Array.isArray(data.readReceipts)) setReadReceipts(data.readReceipts);
    } finally {
      setRefreshing(false);
    }
  }, [group.id]);

  // Subscribe to Supabase Realtime wake-up signals (payloads only carry encrypted ciphertext;
  // handler immediately refetches authorized decrypted messages over HTTPS).
  useEffect(() => {
    if (
      !process.env.NEXT_PUBLIC_SUPABASE_URL ||
      !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ) {
      return;
    }

    const supabase = createBrowserSupabaseClient();
    let cancelled = false;
    let activeChannel: ReturnType<typeof supabase.channel> | null = null;

    const {
      data: { subscription: authSubscription },
    } = supabase.auth.onAuthStateChange(
      (_event: string, nextSession: { access_token?: string } | null) => {
        if (nextSession?.access_token) {
          void supabase.realtime.setAuth(nextSession.access_token);
        }
      }
    );

    async function connectRealtime() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (cancelled || !session?.access_token) {
        return;
      }

      // Authenticate socket as `authenticated` BEFORE phx_join
      await supabase.realtime.setAuth(session.access_token);
      if (cancelled) return;

      const handleChange = (payload?: { new?: { id?: string } }) => {
        const eventRecordId = payload?.new?.id;
        if (eventRecordId && recentSentIdsRef.current.has(eventRecordId)) {
          return;
        }
        if (realtimeTimerRef.current !== null) {
          window.clearTimeout(realtimeTimerRef.current);
        }
        realtimeTimerRef.current = window.setTimeout(() => {
          realtimeTimerRef.current = null;
          void refreshWorkspace();
        }, 300);
      };

      activeChannel = supabase
        .channel(`group-feed-${group.id}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'messages',
            filter: `group_id=eq.${group.id}`,
          },
          handleChange
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'messages',
            filter: `group_id=eq.${group.id}`,
          },
          handleChange
        )
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'tickets',
            filter: `group_id=eq.${group.id}`,
          },
          () => handleChange()
        )
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'tickets',
            filter: `group_id=eq.${group.id}`,
          },
          () => handleChange()
        )
        .subscribe();
    }

    void connectRealtime();

    return () => {
      cancelled = true;
      if (realtimeTimerRef.current !== null) {
        window.clearTimeout(realtimeTimerRef.current);
        realtimeTimerRef.current = null;
      }
      authSubscription.unsubscribe();
      if (activeChannel) {
        void supabase.removeChannel(activeChannel);
      }
    };
  }, [group.id, refreshWorkspace]);

  const activeTicket = useMemo(
    () =>
      selectedTicketId === 'all'
        ? null
        : tickets.find((t) => t.id === selectedTicketId) ?? null,
    [selectedTicketId, tickets]
  );

  const visibleMessages = useMemo(() => {
    const q = threadSearch.trim().toLowerCase();
    return messages.filter((msg) => {
      if (previewAsClient && msg.isInternal) return false;
      if (selectedTicketId !== 'all' && msg.ticketId !== selectedTicketId) {
        return false;
      }
      if (q) {
        const attachmentNames = msg.attachments.map((a) => a.filename).join(' ');
        const haystack =
          `${msg.senderDisplayName} ${msg.content} ${attachmentNames}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [messages, previewAsClient, selectedTicketId, threadSearch]);

  const ticketTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of tickets) {
      map.set(t.id, t.title);
    }
    return map;
  }, [tickets]);

  async function uploadAttachmentFile(file: File) {
    if (pendingAttachments.length >= 5) {
      setComposerError('Maximum 5 attachments per message.');
      return;
    }

    setComposerError('');
    setUploading(true);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('isInternal', String(canUseInternalNotes && isInternalNote));

      const res = await fetch(`/api/groups/${group.id}/attachments`, {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        setComposerError(data.error ?? 'Attachment upload failed.');
        return;
      }

      setPendingAttachments((prev) => [...prev, data.attachment as AttachmentDTO]);
      setLiveStatusText(`Attached ${data.attachment.filename}.`);
    } catch {
      setComposerError('Network error while uploading file.');
    } finally {
      setUploading(false);
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await uploadAttachmentFile(file);
  }

  async function handleComposerPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = Array.from(e.clipboardData?.items ?? []);
    const fileItem = items.find((item) => item.kind === 'file');
    if (!fileItem) return;
    const file = fileItem.getAsFile();
    if (!file) return;
    e.preventDefault();
    await uploadAttachmentFile(file);
  }

  async function handleComposerDrop(e: React.DragEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsDraggingOver(false);
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    await uploadAttachmentFile(file);
  }

  async function handleSendMessage(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setComposerError('');

    const trimmed = replyText.trim();
    if (!trimmed && pendingAttachments.length === 0) {
      setComposerError('Write a message or attach a photo, video, or file before sending.');
      return;
    }

    const prevReplyText = replyText;
    const prevReplyTarget = replyTarget;
    const prevAttachments = pendingAttachments;
    const isInternal = canUseInternalNotes && isInternalNote;
    const activeTicketId = selectedTicketId === 'all' ? null : selectedTicketId;

    const quotePrefix = prevReplyTarget
      ? `> ${prevReplyTarget.senderDisplayName}: ${prevReplyTarget.content.replace(/\s+/g, ' ').trim().slice(0, 140) || 'Attachment'}\n\n`
      : '';
    const finalContent = trimmed ? `${quotePrefix}${trimmed}` : quotePrefix.trim();

    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const viewerName =
      members.find((m) => m.id === viewerId)?.displayName ??
      (viewerRole === 'admin' ? 'Agency Admin' : 'You');
    const optimisticMsg: ThreadMessageDTO = {
      id: tempId,
      groupId: group.id,
      ticketId: activeTicketId,
      senderId: viewerId,
      senderDisplayName: viewerName,
      senderRole: viewerRole,
      content: finalContent,
      isInternal,
      source: 'web',
      redacted: false,
      readByAdmin: viewerRole === 'admin',
      createdAt: new Date().toISOString(),
      attachments: prevAttachments,
    };

    // Optimistic instant render before network response
    setMessages((prev) => [...prev, optimisticMsg]);
    setReplyText('');
    setReplyTarget(null);
    writeDraftToStorage(draftStorageKey, '');
    setPendingAttachments([]);
    setSending(true);
    requestAnimationFrame(() => scrollToLatest('smooth'));

    try {
      const res = await fetch(`/api/groups/${group.id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: finalContent,
          ticketId: activeTicketId,
          isInternal,
          attachmentIds: prevAttachments.map((a) => a.id),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        setReplyText(prevReplyText);
        setReplyTarget(prevReplyTarget);
        writeDraftToStorage(draftStorageKey, prevReplyText);
        setPendingAttachments(prevAttachments);
        setComposerError(data.error ?? 'Failed to send message.');
        return;
      }

      if (data.message && typeof data.message === 'object') {
        const savedMsg = data.message as ThreadMessageDTO;
        recentSentIdsRef.current.add(savedMsg.id);
        window.setTimeout(() => {
          recentSentIdsRef.current.delete(savedMsg.id);
        }, 4000);
        setMessages((prev) =>
          prev.map((m) => (m.id === tempId ? savedMsg : m))
        );
      } else {
        await refreshWorkspace();
      }
      setLiveStatusText('Message sent.');
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setReplyText(prevReplyText);
      setReplyTarget(prevReplyTarget);
      writeDraftToStorage(draftStorageKey, prevReplyText);
      setPendingAttachments(prevAttachments);
      setComposerError('Network error while sending message.');
    } finally {
      setSending(false);
    }
  }

  async function handleTicketFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setTicketError('');
    setTicketUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('isInternal', 'false');

      const res = await fetch(`/api/groups/${group.id}/attachments`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        setTicketError(data.error ?? 'Attachment upload failed.');
        return;
      }
      setTicketAttachments((prev) => [...prev, data.attachment as AttachmentDTO]);
    } catch {
      setTicketError('Network error while uploading file.');
    } finally {
      setTicketUploading(false);
    }
  }

  async function handleCreateTicket(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setTicketError('');

    if (ticketTitle.trim().length < 2) {
      setTicketError('Issue title must be at least 2 characters.');
      return;
    }
    if (!ticketBody.trim()) {
      setTicketError('Describe the issue.');
      return;
    }

    setCreatingTicket(true);
    try {
      const res = await fetch(`/api/groups/${group.id}/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: ticketTitle.trim(),
          priority: ticketPriority,
          initialMessage: ticketBody.trim(),
          attachmentIds: ticketAttachments.map((a) => a.id),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTicketError(data.error ?? 'Could not create issue.');
        return;
      }

      setTicketTitle('');
      setTicketBody('');
      setTicketPriority('normal');
      setTicketAttachments([]);
      setTicketModalOpen(false);
      setViewTab('thread');
      setSelectedTicketId(data.ticket.id as string);
      setLiveStatusText('Issue created.');
      await refreshWorkspace();
      scrollToLatest('smooth');
    } catch {
      setTicketError('Network error while creating issue.');
    } finally {
      setCreatingTicket(false);
    }
  }

  async function handleTicketUpdate(
    ticketId: string,
    updates: {
      status?: TicketStatus;
      priority?: TicketPriority;
      assignedTo?: string | null;
    }
  ) {
    const previousTickets = tickets;
    const previousGroup = group;

    setTickets((prev) =>
      prev.map((t) => {
        if (t.id !== ticketId) return t;
        const nextStatus = updates.status ?? t.status;
        const nextAssignedId =
          updates.assignedTo !== undefined ? updates.assignedTo : t.assignedToId;
        const nextAssignedName =
          updates.assignedTo !== undefined
            ? updates.assignedTo
              ? (members.find((m) => m.id === updates.assignedTo)?.displayName ??
                  t.assignedToName)
              : null
            : t.assignedToName;
        return {
          ...t,
          status: nextStatus,
          priority: updates.priority ?? t.priority,
          assignedToId: nextAssignedId,
          assignedToName: nextAssignedName,
          resolvedAt:
            updates.status !== undefined
              ? updates.status === 'resolved'
                ? new Date().toISOString()
                : null
              : t.resolvedAt,
        };
      })
    );

    if (updates.status !== undefined) {
      const target = previousTickets.find((t) => t.id === ticketId);
      if (target) {
        const wasOpen = target.status !== 'resolved';
        const nowOpen = updates.status !== 'resolved';
        if (wasOpen !== nowOpen) {
          setGroup((g) => ({
            ...g,
            openTicketsCount: Math.max(
              0,
              g.openTicketsCount + (nowOpen ? 1 : -1)
            ),
          }));
        }
      }
      setLiveStatusText(`Issue status updated to ${TICKET_STATUS_LABEL[updates.status]}.`);
    } else {
      setLiveStatusText('Issue updated.');
    }

    try {
      const res = await fetch(`/api/groups/${group.id}/tickets/${ticketId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      if (!res.ok) {
        setTickets(previousTickets);
        setGroup(previousGroup);
        setLiveStatusText('Could not update issue.');
      }
    } catch {
      setTickets(previousTickets);
      setGroup(previousGroup);
      setLiveStatusText('Network error while updating issue.');
    }
  }

  async function handleToggleRedact(msgId: string, currentlyRedacted: boolean) {
    const previousMessages = messages;
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId ? { ...m, redacted: !currentlyRedacted } : m
      )
    );
    try {
      const res = await fetch(`/api/groups/${group.id}/messages/${msgId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ redacted: !currentlyRedacted }),
      });
      if (!res.ok) {
        setMessages(previousMessages);
      }
    } catch {
      setMessages(previousMessages);
    }
  }

  const groupInitial = group.name.trim().charAt(0).toLocaleUpperCase() || 'G';

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#ffffff]">
      {/* Live status announcer for screen readers */}
      <div className="visually-hidden" role="status" aria-live="polite">
        {liveStatusText}
      </div>

      {/* Pinned Top Chat Header */}
      <header className="shrink-0 border-b border-[#e5e5e3] bg-[#ffffff] px-4 sm:px-6 py-3 space-y-2.5">
        {viewerRole === 'admin' && previewAsClient && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-md bg-[#fef9ec] border border-[#f59e0b] text-xs text-[#92400e]">
            <span>
              Previewing client view — internal notes and hidden metadata are suppressed.
            </span>
            <button
              type="button"
              onClick={() => setPreviewAsClient(false)}
              className="underline font-medium hover:text-[#141923]"
            >
              Exit preview
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span
              aria-hidden="true"
              className="shrink-0 w-9 h-9 rounded-sm bg-[#141923] text-[#ffffff] text-sm font-semibold flex items-center justify-center select-none"
            >
              {groupInitial}
            </span>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-semibold text-[#141923] truncate leading-tight">
                {group.name}
              </h2>
              {(() => {
                const seenCount = readReceipts.filter(
                  (r) => r.userId !== viewerId
                ).length;
                return (
                  <p className="text-xs text-[#646870] truncate mt-0.5">
                    <span className="mono">{group.projectCode}</span>
                    {' · '}
                    {members.length} {members.length === 1 ? 'member' : 'members'}
                    {' · '}
                    {group.openTicketsCount} open{' '}
                    {group.openTicketsCount === 1 ? 'issue' : 'issues'}
                    {viewerRole !== 'client' && !previewAsClient && seenCount > 0
                      ? ` · Seen by ${seenCount}`
                      : ''}
                    {group.archived ? ' · Archived' : ''}
                  </p>
                );
              })()}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Segmented View Switcher */}
            <nav
              aria-label="Workspace view"
              className="inline-flex rounded-md bg-[#f1f0ec] p-0.5"
            >
              <button
                type="button"
                onClick={() => setViewTab('thread')}
                className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                  viewTab === 'thread'
                    ? 'bg-[#ffffff] text-[#141923]'
                    : 'text-[#4b5059] hover:text-[#141923]'
                }`}
              >
                Chat
              </button>
              <button
                type="button"
                onClick={() => setViewTab('tickets')}
                className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                  viewTab === 'tickets'
                    ? 'bg-[#ffffff] text-[#141923]'
                    : 'text-[#4b5059] hover:text-[#141923]'
                }`}
              >
                Issues ({tickets.length})
              </button>
              <button
                type="button"
                onClick={() => setViewTab('members')}
                className={`px-3 py-1 rounded text-xs font-medium transition-colors ${
                  viewTab === 'members'
                    ? 'bg-[#ffffff] text-[#141923]'
                    : 'text-[#4b5059] hover:text-[#141923]'
                }`}
              >
                {viewerRole === 'admin' && !previewAsClient ? 'Manage & Info' : 'Group info'}
              </button>
            </nav>

            {viewTab === 'thread' && (
              <button
                type="button"
                onClick={() => setSearchOpen((v) => !v)}
                aria-expanded={searchOpen}
                aria-label="Search messages"
                title="Search messages"
                className={`inline-flex items-center justify-center min-h-9 min-w-9 px-2.5 rounded-md border text-xs transition-colors ${
                  searchOpen || threadSearch
                    ? 'border-[#8a6216] bg-[#fdf8eb] text-[#8a6216]'
                    : 'border-[#d2d1cd] text-[#4b5059] hover:bg-[#f7f7f5] hover:text-[#141923]'
                }`}
              >
                <Search className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}

            {viewerRole === 'admin' && (
              <button
                type="button"
                onClick={() => setPreviewAsClient((v) => !v)}
                className={`inline-flex items-center gap-1 min-h-9 px-2.5 rounded-md border text-xs font-medium transition-colors ${
                  previewAsClient
                    ? 'border-[#f59e0b] bg-[#fef9ec] text-[#92400e]'
                    : 'border-[#d2d1cd] text-[#141923] hover:bg-[#f7f7f5]'
                }`}
                title="Preview what clients can see"
              >
                {previewAsClient ? (
                  <>
                    <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Exit preview</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Client view</span>
                  </>
                )}
              </button>
            )}

            {!group.archived && (
              <button
                type="button"
                onClick={() => setTicketModalOpen(true)}
                className="inline-flex items-center gap-1 min-h-9 px-3 rounded-md bg-[#141923] text-[#ffffff] text-xs font-medium hover:bg-[#232a38] transition-colors"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>New issue</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void refreshWorkspace()}
              disabled={refreshing}
              aria-label="Refresh messages"
              title="Refresh messages"
              className="inline-flex items-center justify-center min-h-9 min-w-9 px-2.5 rounded-md border border-[#d2d1cd] text-xs text-[#4b5059] hover:bg-[#f7f7f5] hover:text-[#141923]"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {/* Sub-toolbar for search or active issue filter */}
        {viewTab === 'thread' &&
          (searchOpen || threadSearch || selectedTicketId !== 'all' || tickets.length > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                {tickets.length > 0 && (
                  <>
                    <label
                      htmlFor="ticket-filter"
                      className="text-[#4b5059] font-medium"
                    >
                      Topic:
                    </label>
                    <select
                      id="ticket-filter"
                      value={selectedTicketId}
                      onChange={(e) => handleSelectTicket(e.target.value)}
                      className="compact-input w-auto min-w-44"
                    >
                      <option value="all">All group chat</option>
                      {tickets.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} ({TICKET_STATUS_LABEL[t.status]})
                        </option>
                      ))}
                    </select>
                  </>
                )}

                {activeTicket && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-sm font-medium ${TICKET_STATUS_STYLE[activeTicket.status]}`}
                    >
                      {TICKET_STATUS_LABEL[activeTicket.status]}
                    </span>
                    {(viewerRole === 'admin' || viewerRole === 'employee') &&
                      !previewAsClient && (
                        <>
                          <select
                            aria-label="Update issue status"
                            value={activeTicket.status}
                            onChange={(e) =>
                              void handleTicketUpdate(activeTicket.id, {
                                status: e.target.value as TicketStatus,
                              })
                            }
                            className="compact-input w-auto min-w-36"
                          >
                            <option value="open">Open</option>
                            <option value="in_progress">In progress</option>
                            <option value="waiting_client">Waiting on client</option>
                            <option value="resolved">Resolved</option>
                          </select>
                          <select
                            aria-label="Assign employee"
                            value={activeTicket.assignedToId ?? ''}
                            onChange={(e) =>
                              void handleTicketUpdate(activeTicket.id, {
                                assignedTo: e.target.value || null,
                              })
                            }
                            className="compact-input w-auto min-w-36"
                          >
                            <option value="">Unassigned</option>
                            {teamMembers.map((tm) => (
                              <option key={tm.id} value={tm.id}>
                                {tm.displayName}
                              </option>
                            ))}
                          </select>
                        </>
                      )}
                  </div>
                )}
              </div>

              {(searchOpen || threadSearch) && (
                <search>
                  <form onSubmit={(e) => e.preventDefault()} className="relative">
                    <label htmlFor={threadSearchId} className="visually-hidden">
                      Search messages
                    </label>
                    <Search
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#646870] pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id={threadSearchId}
                      type="search"
                      value={threadSearch}
                      onChange={(e) => setThreadSearch(e.target.value)}
                      placeholder="Find in chat..."
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      className="compact-input pl-8 w-48 sm:w-56 bg-[#f7f7f5] border-transparent focus:bg-[#ffffff]"
                    />
                  </form>
                </search>
              )}
            </div>
          )}
      </header>

      {/* TAB 1: MESSENGER CHAT VIEW */}
      {viewTab === 'thread' && (
        <>
          {/* Admin quick-onboard callout when group has zero members */}
          {viewerRole === 'admin' && !previewAsClient && members.length === 0 && (
            <div className="shrink-0 bg-[#fdf8eb] border-b border-[#e5d4aa] px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-[#141923]">
                No clients or team members are added to this room yet.
              </span>
              <button
                type="button"
                onClick={() => setViewTab('members')}
                className="font-semibold text-[#8a6216] underline hover:text-[#141923]"
              >
                Add members & configure
              </button>
            </div>
          )}

          {/* Scrollable Message Timeline */}
          <section
            aria-label="Conversation messages"
            className="flex-1 min-h-0 overflow-y-auto chat-scroll-pane px-4 sm:px-6 py-5 space-y-1.5 bg-[#f9f9f8]"
          >
            {visibleMessages.length === 0 ? (
              <div className="py-16 text-center max-w-sm mx-auto space-y-2">
                <p className="text-sm font-medium text-[#141923]">
                  Start the conversation
                </p>
                <p className="text-xs text-[#646870]">
                  Send a message, photo, or video clip below.
                </p>
              </div>
            ) : (
              visibleMessages.map((msg, idx) => {
                const prevMsg = idx > 0 ? visibleMessages[idx - 1] : undefined;
                const showDayDivider =
                  !prevMsg ||
                  getCalendarDayKey(prevMsg.createdAt) !==
                    getCalendarDayKey(msg.createdAt);
                const collapsed =
                  !showDayDivider && shouldCollapseWithPrevious(prevMsg, msg);
                const dayLabel = showDayDivider
                  ? formatDayDividerLabel(msg.createdAt)
                  : '';
                const isSelf = msg.senderId === viewerId;
                const linkedTicket = msg.ticketId
                  ? ticketTitleMap.get(msg.ticketId)
                  : null;
                const senderInitial =
                  msg.senderDisplayName.trim().charAt(0).toLocaleUpperCase() || 'M';

                const bubbleClass = msg.isInternal
                  ? 'bg-[#fef9ec] border border-[#e5d4aa] border-l-[3px] border-l-[#92400e]'
                  : isSelf
                    ? 'bg-[#efeeea] border border-[#d2d1cd]'
                    : 'bg-[#ffffff] border border-[#e5e5e3]';

                return (
                  <div
                    key={msg.id}
                    className={
                      showDayDivider ? 'pt-1' : collapsed ? 'pt-0.5' : 'pt-2.5'
                    }
                  >
                    {showDayDivider && dayLabel && (
                      <div
                        role="separator"
                        aria-label={dayLabel}
                        className="flex items-center gap-3 my-4"
                      >
                        <div
                          className="h-px flex-1 bg-[#e5e5e3]"
                          aria-hidden="true"
                        />
                        <span className="px-2.5 py-0.5 rounded-sm border border-[#e5e5e3] bg-[#ffffff] text-[11px] font-medium text-[#646870]">
                          {dayLabel}
                        </span>
                        <div
                          className="h-px flex-1 bg-[#e5e5e3]"
                          aria-hidden="true"
                        />
                      </div>
                    )}

                    <div
                      className={`group flex items-end gap-2.5 ${
                        isSelf ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      {!isSelf && (
                        <span
                          aria-hidden="true"
                          className={`shrink-0 w-7 h-7 rounded-sm bg-[#e5e5e3] text-[#141923] text-xs font-semibold flex items-center justify-center mb-0.5 select-none ${
                            collapsed ? 'invisible' : ''
                          }`}
                        >
                          {senderInitial}
                        </span>
                      )}

                      <article
                        className={`rounded-md px-3.5 max-w-[min(86%,38rem)] ${
                          collapsed ? 'py-2' : 'py-2.5'
                        } ${bubbleClass}`}
                      >
                        {!collapsed && (
                          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-1">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              <span className="font-semibold text-[#141923]">
                                {msg.senderDisplayName}
                                {isSelf ? ' (You)' : ''}
                              </span>
                              <span className="text-[#646870]">
                                · {ROLE_LABEL[msg.senderRole]}
                              </span>
                              {msg.isInternal && (
                                <span className="inline-flex items-center gap-1 font-medium text-[#92400e]">
                                  <Lock className="w-3 h-3" aria-hidden="true" />
                                  <span>Internal note</span>
                                </span>
                              )}
                              {msg.source === 'email_relay' && (
                                <span className="text-[#646870]">· via relay</span>
                              )}
                              {linkedTicket && selectedTicketId === 'all' && (
                                <button
                                  type="button"
                                  onClick={() => handleSelectTicket(msg.ticketId!)}
                                  className="text-[#8a6216] underline hover:text-[#141923]"
                                >
                                  · {linkedTicket}
                                </button>
                              )}
                            </div>

                            <div className="flex items-center gap-2.5 text-[11px] text-[#646870]">
                              <TimeAgo date={msg.createdAt} short />
                              {!msg.redacted && !group.archived && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (msg.isInternal && canUseInternalNotes) {
                                      setIsInternalNote(true);
                                    }
                                    setReplyTarget(msg);
                                    replyTextareaRef.current?.focus();
                                  }}
                                  className="inline-flex items-center gap-1 text-[#4b5059] hover:text-[#141923] underline"
                                >
                                  <CornerUpLeft
                                    className="w-3 h-3"
                                    aria-hidden="true"
                                  />
                                  <span>Reply</span>
                                </button>
                              )}
                              {viewerRole === 'admin' && !previewAsClient && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleToggleRedact(msg.id, msg.redacted)
                                  }
                                  className="text-[#4b5059] hover:text-[#b91c1c] underline"
                                >
                                  {msg.redacted ? 'Restore' : 'Redact'}
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                      {msg.redacted ? (
                        <p className="text-sm text-[#646870]">
                          Message redacted by admin.
                        </p>
                      ) : msg.content.trim().length > 0 ? (
                        <SafeMessageBody text={msg.content} />
                      ) : null}

                      {msg.attachments.length > 0 && (
                        <ul className="mt-2.5 space-y-2">
                          {msg.attachments.map((att) => {
                            const isImage = att.mimeType.startsWith('image/');
                            const isVideo = att.mimeType.startsWith('video/');
                            const inlineUrl = `/api/attachments/${att.id}?inline=1`;
                            const downloadUrl = `/api/attachments/${att.id}`;

                            return (
                              <li key={att.id} className="space-y-1">
                                {isImage ? (
                                  <>
                                    <a
                                      href={inlineUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="block"
                                    >
                                      {/* eslint-disable-next-line @next/next/no-img-element */}
                                      <img
                                        src={inlineUrl}
                                        alt={att.filename}
                                        className="block max-w-full sm:max-w-xs max-h-72 rounded-md border border-[#e5e5e3] object-cover"
                                        loading="lazy"
                                      />
                                    </a>
                                    <div className="flex items-center gap-2 text-xs text-[#4b5059]">
                                      <span className="truncate max-w-48">
                                        {att.filename}
                                      </span>
                                      <span>({formatBytes(att.sizeBytes)})</span>
                                      <a
                                        href={downloadUrl}
                                        className="inline-flex items-center gap-1 text-[#8a6216] underline hover:text-[#141923]"
                                      >
                                        <Download className="w-3 h-3" aria-hidden="true" />
                                        <span>Download</span>
                                      </a>
                                    </div>
                                  </>
                                ) : isVideo ? (
                                  <>
                                    <video
                                      src={inlineUrl}
                                      controls
                                      preload="metadata"
                                      width={480}
                                      height={270}
                                      {...({ loading: 'lazy' } as Record<string, string>)}
                                      className="block w-full max-w-sm rounded-md border border-[#e5e5e3] bg-[#141923] aspect-video"
                                      aria-label={att.filename}
                                    />
                                    <div className="flex items-center gap-2 text-xs text-[#4b5059]">
                                      <span className="truncate max-w-48">
                                        {att.filename}
                                      </span>
                                      <span>({formatBytes(att.sizeBytes)})</span>
                                      <a
                                        href={downloadUrl}
                                        className="inline-flex items-center gap-1 text-[#8a6216] underline hover:text-[#141923]"
                                      >
                                        <Download className="w-3 h-3" aria-hidden="true" />
                                        <span>Download</span>
                                      </a>
                                    </div>
                                  </>
                                ) : (
                                  <a
                                    href={downloadUrl}
                                    className="inline-flex items-center gap-2 px-3 py-2 rounded-md border border-[#e5e5e3] bg-[#ffffff] text-sm text-[#141923] hover:border-[#8a6216] transition-colors"
                                  >
                                    <Paperclip
                                      className="w-3.5 h-3.5 shrink-0 text-[#8a6216]"
                                      aria-hidden="true"
                                    />
                                    <span>{att.filename}</span>
                                    <span className="text-xs text-[#646870]">
                                      ({formatBytes(att.sizeBytes)})
                                    </span>
                                  </a>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      {collapsed && (
                        <div className="mt-1 flex items-center justify-end gap-2.5 text-[11px] text-[#646870]">
                          <TimeAgo date={msg.createdAt} short />
                          {!msg.redacted && !group.archived && (
                            <button
                              type="button"
                              onClick={() => {
                                if (msg.isInternal && canUseInternalNotes) {
                                  setIsInternalNote(true);
                                }
                                setReplyTarget(msg);
                                replyTextareaRef.current?.focus();
                              }}
                              className="inline-flex items-center gap-1 text-[#4b5059] hover:text-[#141923] underline"
                            >
                              <CornerUpLeft
                                className="w-3 h-3"
                                aria-hidden="true"
                              />
                              <span>Reply</span>
                            </button>
                          )}
                          {viewerRole === 'admin' && !previewAsClient && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleToggleRedact(msg.id, msg.redacted)
                              }
                              className="text-[#4b5059] hover:text-[#b91c1c] underline"
                            >
                              {msg.redacted ? 'Restore' : 'Redact'}
                            </button>
                          )}
                        </div>
                      )}
                      </article>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={feedEndRef} />
          </section>

          {/* Pinned Bottom Unified Composer */}
          {group.archived ? (
            <div className="shrink-0 border-t border-[#e5e5e3] bg-[#f7f7f5] px-4 sm:px-6 py-3 text-sm text-[#4b5059]">
              This group is archived. Messaging is closed.
            </div>
          ) : (
            <div className="shrink-0 border-t border-[#e5e5e3] bg-[#ffffff] px-4 sm:px-6 py-3">
              <form
                onSubmit={handleSendMessage}
                onDragOver={(e) => {
                  if (uploading) return;
                  e.preventDefault();
                  if (!isDraggingOver) setIsDraggingOver(true);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setIsDraggingOver(false);
                  }
                }}
                onDrop={(e) => {
                  void handleComposerDrop(e);
                }}
                className={`rounded-md border p-2.5 transition-colors ${
                  isDraggingOver
                    ? 'border-[#8a6216] bg-[#f9f9f8]'
                    : canUseInternalNotes && isInternalNote
                      ? 'border-[#f59e0b] bg-[#fef9ec]'
                      : 'border-[#d2d1cd] bg-[#ffffff] focus-within:border-[#8a6216]'
                }`}
              >
                {/* Top Strip Inside Composer */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-1.5 text-xs">
                  {canUseInternalNotes ? (
                    <fieldset className="inline-flex items-center gap-1 rounded-md bg-[#f1f0ec] p-0.5">
                      <legend className="visually-hidden">Message visibility</legend>
                      <label
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded cursor-pointer transition-colors ${
                          !isInternalNote
                            ? 'bg-[#ffffff] text-[#141923] font-medium'
                            : 'text-[#4b5059] hover:text-[#141923]'
                        }`}
                      >
                        <input
                          type="radio"
                          name="visibility"
                          checked={!isInternalNote}
                          onChange={() => setIsInternalNote(false)}
                          className="visually-hidden"
                        />
                        <span>Public reply</span>
                      </label>
                      <label
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded cursor-pointer transition-colors ${
                          isInternalNote
                            ? 'bg-[#fef3c7] text-[#92400e] font-medium'
                            : 'text-[#4b5059] hover:text-[#141923]'
                        }`}
                      >
                        <input
                          type="radio"
                          name="visibility"
                          checked={isInternalNote}
                          onChange={() => setIsInternalNote(true)}
                          className="visually-hidden"
                        />
                        <Lock className="w-3 h-3" aria-hidden="true" />
                        <span>Internal note (team only)</span>
                      </label>
                    </fieldset>
                  ) : (
                    <span className="text-[#646870]">
                      {activeTicket ? `Topic: ${activeTicket.title}` : 'Group message'}
                    </span>
                  )}

                  {replyText.trim().length > 0 && (
                    <span className="text-[#646870]">Draft saved</span>
                  )}
                </div>

                {/* Quoted Reply Strip */}
                {replyTarget && (
                  <div className="mb-2 flex items-start justify-between gap-2 rounded-sm border border-[#e5e5e3] border-l-[3px] border-l-[#8a6216] bg-[#f9f9f8] px-2.5 py-1.5 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-[#141923]">
                        Replying to {replyTarget.senderDisplayName}
                        {replyTarget.isInternal ? ' (Internal note)' : ''}
                      </p>
                      <p className="truncate text-[#646870]">
                        {replyTarget.content.replace(/\s+/g, ' ').trim() ||
                          'Attachment'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyTarget(null)}
                      aria-label="Cancel reply"
                      className="shrink-0 p-1 text-[#646870] hover:text-[#141923]"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}

                {/* Pending Attachments Strip */}
                {pendingAttachments.length > 0 && (
                  <ul className="flex flex-wrap gap-2 px-1 pb-2">
                    {pendingAttachments.map((att) => {
                      const isImage = att.mimeType.startsWith('image/');
                      const isVideo = att.mimeType.startsWith('video/');
                      return (
                        <li
                          key={att.id}
                          className="flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-[#e5e5e3] bg-[#f9f9f8] text-xs text-[#141923]"
                        >
                          {isImage ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={`/api/attachments/${att.id}?inline=1`}
                              alt={att.filename}
                              className="w-7 h-7 rounded-sm object-cover border border-[#e5e5e3]"
                            />
                          ) : isVideo ? (
                            <Film className="w-4 h-4 text-[#8a6216]" aria-hidden="true" />
                          ) : (
                            <Paperclip
                              className="w-4 h-4 text-[#4b5059]"
                              aria-hidden="true"
                            />
                          )}
                          <span className="truncate max-w-40">{att.filename}</span>
                          <span className="text-[#646870]">
                            ({formatBytes(att.sizeBytes)})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingAttachments((prev) =>
                                prev.filter((item) => item.id !== att.id)
                              )
                            }
                            className="underline text-[#b91c1c] ml-1"
                          >
                            Remove
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {/* Borderless Textarea Inside Composer */}
                <div>
                  <label htmlFor={replyInputId} className="visually-hidden">
                    {canUseInternalNotes && isInternalNote
                      ? 'Internal team note'
                      : activeTicket
                        ? `Reply on ${activeTicket.title}`
                        : 'Message'}
                  </label>
                  <textarea
                    ref={replyTextareaRef}
                    id={replyInputId}
                    name="content"
                    value={replyText}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setReplyText(nextVal);
                      writeDraftToStorage(draftStorageKey, nextVal);
                      if (composerError) setComposerError('');
                    }}
                    onPaste={(e) => {
                      void handleComposerPaste(e);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        if (e.nativeEvent.isComposing || e.keyCode === 229) {
                          return;
                        }
                        e.currentTarget.form?.requestSubmit();
                      }
                    }}
                    placeholder={
                      canUseInternalNotes && isInternalNote
                        ? 'Write an internal note visible only to your team...'
                        : pendingAttachments.length > 0
                          ? 'Add a caption...'
                          : 'Write a message or paste/drop media (Enter to send)'
                    }
                    rows={2}
                    className="composer-field text-sm text-[#141923] placeholder-[#646870]"
                  />
                </div>

                {composerError && (
                  <p className="px-1 pb-1.5 text-xs text-[#b91c1c]" role="alert">
                    {composerError}
                  </p>
                )}

                {/* Bottom Action Toolbar Inside Composer */}
                <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#e5e5e3]">
                  <div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      onChange={(e) => void handleFileSelect(e)}
                      accept={ATTACHMENT_ACCEPT}
                      className="visually-hidden"
                      id="group-attachment-input"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading || pendingAttachments.length >= 5}
                      title="Attach photo, video, or file"
                      aria-label="Attach photo, video, or file"
                      className="inline-flex items-center gap-1.5 min-h-9 px-2.5 rounded-md text-xs font-medium text-[#4b5059] hover:bg-[#f7f7f5] hover:text-[#141923] disabled:opacity-50 transition-colors"
                    >
                      <Paperclip className="w-4 h-4 text-[#8a6216]" aria-hidden="true" />
                      <span>{uploading ? 'Uploading...' : 'Media / File'}</span>
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={
                      sending ||
                      uploading ||
                      (replyText.trim().length === 0 && pendingAttachments.length === 0)
                    }
                    className={`inline-flex items-center justify-center gap-1.5 min-h-9 px-4 rounded-md text-xs font-medium text-[#ffffff] disabled:opacity-45 transition-colors ${
                      canUseInternalNotes && isInternalNote
                        ? 'bg-[#92400e] hover:bg-[#78350f]'
                        : 'bg-[#141923] hover:bg-[#232a38]'
                    }`}
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {sending
                        ? 'Sending...'
                        : canUseInternalNotes && isInternalNote
                          ? 'Save note'
                          : 'Send'}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          )}
        </>
      )}

      {/* TAB 2: ISSUES */}
      {viewTab === 'tickets' && (
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 space-y-4 bg-[#ffffff]">
          {tickets.length === 0 ? (
            <div className="py-12 text-center space-y-1.5">
              <p className="text-sm font-medium text-[#141923]">
                No issues logged in this group yet
              </p>
              <p className="text-xs text-[#646870]">
                Use New issue to track a bug report or deliverable.
              </p>
            </div>
          ) : (
            <div
              className="table-region rounded-md border border-[#e5e5e3] bg-[#ffffff]"
              tabIndex={0}
              role="region"
              aria-label="Group issues"
            >
              <table className="data-table">
                <caption className="visually-hidden">
                  Issues raised inside {group.name}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Issue</th>
                    <th scope="col">Status</th>
                    <th scope="col">Priority</th>
                    <th scope="col">Assignee</th>
                    <th scope="col">Raised by</th>
                    <th scope="col">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {tickets.map((t) => (
                    <tr key={t.id}>
                      <th scope="row">
                        <div className="flex items-center gap-2">
                          <IssueStatusGlyph status={t.status} />
                          <span className="mono text-[11px] text-[#646870]">
                            #{t.id.slice(0, 6)}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              handleSelectTicket(t.id);
                              setViewTab('thread');
                            }}
                            className="text-left text-[#141923] font-medium underline hover:text-[#8a6216]"
                          >
                            {t.title}
                          </button>
                        </div>
                      </th>
                      <td data-label="Status">
                        {(viewerRole === 'admin' || viewerRole === 'employee') &&
                        !previewAsClient ? (
                          <div className="inline-flex items-center gap-1.5">
                            <IssueStatusGlyph status={t.status} />
                            <select
                              aria-label={`Status for ${t.title}`}
                              value={t.status}
                              onChange={(e) =>
                                void handleTicketUpdate(t.id, {
                                  status: e.target.value as TicketStatus,
                                })
                              }
                              className="compact-input w-auto"
                            >
                              <option value="open">Open</option>
                              <option value="in_progress">In progress</option>
                              <option value="waiting_client">Waiting on client</option>
                              <option value="resolved">Resolved</option>
                            </select>
                          </div>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-sm text-xs font-medium ${TICKET_STATUS_STYLE[t.status]}`}
                          >
                            <IssueStatusGlyph status={t.status} />
                            <span>{TICKET_STATUS_LABEL[t.status]}</span>
                          </span>
                        )}
                      </td>
                      <td data-label="Priority">
                        {(viewerRole === 'admin' || viewerRole === 'employee') &&
                        !previewAsClient ? (
                          <div className="inline-flex items-center gap-1.5">
                            <IssuePriorityGlyph priority={t.priority} />
                            <select
                              aria-label={`Priority for ${t.title}`}
                              value={t.priority}
                              onChange={(e) =>
                                void handleTicketUpdate(t.id, {
                                  priority: e.target.value as TicketPriority,
                                })
                              }
                              className="compact-input w-auto"
                            >
                              <option value="normal">Normal</option>
                              <option value="urgent">Urgent</option>
                            </select>
                          </div>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                              t.priority === 'urgent' ? 'text-[#b91c1c]' : 'text-[#4b5059]'
                            }`}
                          >
                            <IssuePriorityGlyph priority={t.priority} />
                            <span>{t.priority === 'urgent' ? 'Urgent' : 'Normal'}</span>
                          </span>
                        )}
                      </td>
                      <td data-label="Assignee">
                        {(viewerRole === 'admin' || viewerRole === 'employee') &&
                        !previewAsClient ? (
                          <select
                            aria-label={`Assignee for ${t.title}`}
                            value={t.assignedToId ?? ''}
                            onChange={(e) =>
                              void handleTicketUpdate(t.id, {
                                assignedTo: e.target.value || null,
                              })
                            }
                            className="compact-input w-auto"
                          >
                            <option value="">Unassigned</option>
                            {teamMembers.map((tm) => (
                              <option key={tm.id} value={tm.id}>
                                {tm.displayName}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span>{t.assignedToName ?? 'Assigned team'}</span>
                        )}
                      </td>
                      <td data-label="Raised by">{t.raisedByName}</td>
                      <td data-label="Updated" className="whitespace-nowrap">
                        <TimeAgo date={t.updatedAt} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: GROUP INFO, ADMIN CONTROLS & PARTICIPANTS */}
      {viewTab === 'members' && (
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-5 space-y-8 bg-[#ffffff]">
          <section className="space-y-2">
            <h3 className="text-base font-semibold text-[#141923]">Workspace details</h3>
            <p className="text-sm text-[#4b5059] max-w-[65ch]">
              {group.description || 'Private project channel'}
            </p>
            <div className="text-xs text-[#646870] pt-1">
              Response SLA target: {group.slaHours}h · Last updated{' '}
              <TimeAgo date={group.lastActivityAt} />
            </div>
          </section>

          {viewerRole === 'admin' && !previewAsClient && adminActionsSlot}

          <section className="space-y-3 pt-6 border-t border-[#e5e5e3]">
            <div>
              <h3 className="text-base font-semibold text-[#141923]">
                Participants ({members.length})
              </h3>
              <p className="text-sm text-[#4b5059] max-w-[65ch] mt-0.5">
                Only admin-assigned display names appear here.
              </p>
            </div>
            <div
              className="table-region rounded-md border border-[#e5e5e3] bg-[#ffffff]"
              tabIndex={0}
              role="region"
              aria-label="Group participants"
            >
              <table className="data-table">
                <caption className="visually-hidden">
                  Masked participants in {group.name}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Display name</th>
                    <th scope="col">Role</th>
                    <th scope="col">Status</th>
                    {viewerRole === 'admin' && !previewAsClient && (
                      <th scope="col">Last seen (admin only)</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {members.map((m) => {
                    const seenAt = readReceiptByUserId.get(m.id);
                    return (
                      <tr key={m.id}>
                        <th scope="row">
                          {m.displayName}
                          {m.id === viewerId ? ' (You)' : ''}
                        </th>
                        <td data-label="Role">
                          <span className="text-xs font-medium text-[#4b5059]">
                            {ROLE_LABEL[m.role]}
                          </span>
                        </td>
                        <td data-label="Status">
                          <span
                            className={`text-xs font-medium ${
                              m.status === 'active' ? 'text-[#15803d]' : 'text-[#b91c1c]'
                            }`}
                          >
                            {m.status === 'active' ? 'Active' : 'Suspended'}
                          </span>
                        </td>
                        {viewerRole === 'admin' && !previewAsClient && (
                          <td data-label="Last seen" className="whitespace-nowrap">
                            {seenAt ? (
                              <TimeAgo date={seenAt} />
                            ) : (
                              <span className="text-[#646870]">Not opened yet</span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* NEW ISSUE MODAL */}
      <NativeDialog
        open={ticketModalOpen}
        onClose={() => setTicketModalOpen(false)}
        title="Raise a new issue"
      >
        <form onSubmit={handleCreateTicket} className="space-y-4">
          <div>
            <label
              htmlFor={ticketTitleId}
              className="block text-sm font-medium text-[#141923] mb-1"
            >
              Issue summary
            </label>
            <input
              id={ticketTitleId}
              type="text"
              required
              minLength={2}
              maxLength={140}
              value={ticketTitle}
              onChange={(e) => setTicketTitle(e.target.value)}
              placeholder="Checkout webhook returns 502 on staging"
              autoFocus
            />
          </div>

          <div>
            <span className="block text-sm font-medium text-[#141923] mb-1.5">
              Priority
            </span>
            <div className="flex items-center gap-3">
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-md border border-[#d2d1cd] text-sm cursor-pointer has-[:checked]:border-[#8a6216] has-[:checked]:bg-[#fdf8eb]">
                <input
                  type="radio"
                  name="priority"
                  value="normal"
                  checked={ticketPriority === 'normal'}
                  onChange={() => setTicketPriority('normal')}
                  className="w-4 h-4 accent-[#141923]"
                />
                <span>Normal</span>
              </label>
              <label className="inline-flex items-center gap-2 px-3 py-2 rounded-md border border-[#d2d1cd] text-sm cursor-pointer has-[:checked]:border-[#b91c1c] has-[:checked]:bg-[#fef2f2]">
                <input
                  type="radio"
                  name="priority"
                  value="urgent"
                  checked={ticketPriority === 'urgent'}
                  onChange={() => setTicketPriority('urgent')}
                  className="w-4 h-4 accent-[#b91c1c]"
                />
                <span>Urgent</span>
              </label>
            </div>
          </div>

          <div>
            <label
              htmlFor={ticketBodyId}
              className="block text-sm font-medium text-[#141923] mb-1"
            >
              Details
            </label>
            <textarea
              id={ticketBodyId}
              required
              rows={4}
              value={ticketBody}
              onChange={(e) => setTicketBody(e.target.value)}
              placeholder="Steps to reproduce, expected outcome, or environment notes."
            />
          </div>

          <div className="space-y-2">
            <input
              ref={ticketFileInputRef}
              type="file"
              onChange={(e) => void handleTicketFileSelect(e)}
              accept={ATTACHMENT_ACCEPT}
              className="visually-hidden"
              id="ticket-attachment-input"
            />
            <button
              type="button"
              onClick={() => ticketFileInputRef.current?.click()}
              disabled={ticketUploading || ticketAttachments.length >= 5}
              className="inline-flex items-center gap-1.5 min-h-10 px-3 rounded-md border border-[#d2d1cd] text-sm text-[#141923] hover:bg-[#f7f7f5]"
            >
              <Paperclip className="w-4 h-4 text-[#8a6216]" aria-hidden="true" />
              <span>
                {ticketUploading ? 'Uploading...' : 'Attach photo, video, or file'}
              </span>
            </button>
            {ticketAttachments.length > 0 && (
              <ul className="space-y-1 text-sm">
                {ticketAttachments.map((att) => (
                  <li key={att.id} className="flex items-center gap-3 text-[#4b5059]">
                    <span>
                      {att.filename} ({formatBytes(att.sizeBytes)})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setTicketAttachments((prev) =>
                          prev.filter((item) => item.id !== att.id)
                        )
                      }
                      className="text-xs underline text-[#b91c1c]"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {ticketError && (
            <p className="text-sm text-[#b91c1c]" role="alert">
              {ticketError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setTicketModalOpen(false)}
              className="min-h-10 px-4 rounded-md border border-[#d2d1cd] text-sm text-[#141923] hover:bg-[#f7f7f5]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creatingTicket || ticketUploading}
              className="min-h-10 px-5 rounded-md bg-[#141923] text-[#ffffff] text-sm font-medium hover:bg-[#232a38] disabled:opacity-60"
            >
              {creatingTicket ? 'Creating...' : 'Create issue'}
            </button>
          </div>
        </form>
      </NativeDialog>
    </div>
  );
}
