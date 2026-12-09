import React, { useEffect, useMemo, useState } from "react";
import { FlatList, Linking, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { decide, loadApprovals, reasonRequired, type ApprovalItem, type ApprovalKind } from "../../api/approvals";
import { errorMessage, mediaUrl } from "../../api/client";
import { useUser } from "../../auth/AuthProvider";
import { formatWhen } from "../../lib/format";
import { DATE_WINDOWS, matchesQuery, withinWindow, type DateWindow } from "../../lib/inboxFilters";
import { useQuery } from "../../lib/useQuery";
import type { RootScreenProps } from "../../navigation/types";
import { useTheme } from "../../theme/ThemeProvider";
import { space, toneColors, type Tone } from "../../theme/tokens";
import { ActionSheet, Avatar, Badge, Button, Card, CheckSquare, FilterBar, EmptyState, ErrorState, Field, Icon, InlineError, Loading, Sheet, Text, type IconName } from "../../ui";

const KINDS: { key: "ALL" | ApprovalKind; label: string; icon: IconName; tone: Tone }[] = [
  { key: "ALL", label: "All", icon: "file-tray-full-outline", tone: "primary" },
  { key: "leave", label: "Leave", icon: "airplane", tone: "primary" },
  { key: "delete", label: "Deletes", icon: "trash", tone: "danger" },
  { key: "fix", label: "Fixes", icon: "time", tone: "warning" },
  { key: "payment", label: "Payments", icon: "cash", tone: "success" },
  { key: "inventory", label: "Inventory", icon: "business", tone: "primary" },
  { key: "status", label: "Status", icon: "swap-horizontal", tone: "violet" },
  { key: "user", label: "Users", icon: "person-remove", tone: "danger" },
];

const STATUS_TONE: Record<string, Tone> = { PENDING: "warning", APPROVED: "success", REJECTED: "danger", CANCELLED: "neutral" };
const itemKey = (item: ApprovalItem) => `${item.kind}-${item.id}`;

export const ApprovalsScreen = ({ navigation }: RootScreenProps<"Approvals">) => {
  const user = useUser();
  const { colors } = useTheme();
  const [kind, setKind] = useState<"ALL" | ApprovalKind>("ALL");
  const [show, setShow] = useState<"PENDING" | "DONE">("PENDING");
  const [when, setWhen] = useState<DateWindow>("ALL");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmBulk, setConfirmBulk] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectNote, setRejectNote] = useState("");
  const [rejectNoteError, setRejectNoteError] = useState<string | null>(null);
  const [bulkMode, setBulkMode] = useState<"approve" | "reject" | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const { data, loading, error, refreshing, refresh, reload } = useQuery(loadApprovals, []);

  const items = useMemo(
    () =>
      (data || []).filter(
        (item) =>
          (kind === "ALL" || item.kind === kind) &&
          (show === "PENDING" ? item.status === "PENDING" : item.status !== "PENDING") &&
          withinWindow(item.createdAt, when) &&
          matchesQuery([item.title, item.detail, item.note, item.requestedBy?.name], query),
      ),
    [data, kind, show, when, query],
  );
  const pendingBy = (key: "ALL" | ApprovalKind) => (data || []).filter((item) => item.status === "PENDING" && (key === "ALL" || item.kind === key)).length;
  const selectedItems = items.filter((item) => item.status === "PENDING" && selected.has(itemKey(item)));
  const allVisibleSelected = show === "PENDING" && items.length > 0 && selectedItems.length === items.length;
  const bulkBusy = bulkMode !== null;

  useEffect(() => {
    const pending = new Set((data || []).filter((item) => item.status === "PENDING").map(itemKey));
    setSelected((current) => {
      if (![...current].some((key) => !pending.has(key))) return current;
      return new Set([...current].filter((key) => pending.has(key)));
    });
  }, [data]);

  const clearSelection = () => setSelected(new Set());
  const toggleSelection = (key: string) => setSelected((current) => {
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });
  const selectVisible = () => setSelected(allVisibleSelected ? new Set() : new Set(items.map(itemKey)));

  const processSelected = async (approve: boolean, note = "") => {
    const batch = selectedItems.slice();
    if (!batch.length || bulkBusy) return;
    if (!approve && batch.some((item) => reasonRequired(item.kind, false)) && !note.trim()) {
      setRejectNoteError("Add a reason for inventory or status requests.");
      return;
    }
    setRejectOpen(false);
    setBulkMode(approve ? "approve" : "reject");
    setBulkError(null);
    setBulkNotice(null);
    const failed: string[] = [];
    let firstError: string | null = null;
    for (const item of batch) {
      try {
        await decide(item, approve, note, user.role);
      } catch (err) {
        failed.push(itemKey(item));
        firstError ||= errorMessage(err);
      }
    }
    const completed = batch.length - failed.length;
    setSelected(new Set(failed));
    if (completed) setBulkNotice(`${completed} decision${completed === 1 ? "" : "s"} saved.`);
    if (failed.length) setBulkError(`${failed.length} could not be processed. ${firstError || "Please try again."}`);
    setBulkMode(null);
    reload();
  };

  const openReject = () => {
    setRejectNote("");
    setRejectNoteError(null);
    setRejectOpen(true);
  };

  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} onRetry={refresh} />;

  return (
    <View style={styles.root}>
    <FlatList
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={[styles.list, !items.length && styles.grow]}
      data={items}
      keyExtractor={(item) => `${item.kind}-${item.id}`}
      ItemSeparatorComponent={() => <View style={styles.separator} />}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary} colors={[colors.primary]} />}
      ListHeaderComponent={
        <View style={styles.header}>
          <FilterBar
            inset
            filters={[
              {
                label: "Type",
                icon: "file-tray-full-outline",
                options: KINDS.filter((item) => item.key === "ALL" || (data || []).some((entry) => entry.kind === item.key)).map((item) => ({
                  key: item.key,
                  label: item.key === "ALL" ? "Everything" : item.label,
                  count: show === "PENDING" ? pendingBy(item.key) : undefined,
                })),
                value: kind,
                onChange: (key: string) => { clearSelection(); setKind(key as typeof kind); },
              },
              {
                label: "Show",
                icon: "time-outline",
                options: [
                  { key: "PENDING", label: "Waiting", count: pendingBy("ALL"), hint: "Needs your decision" },
                  { key: "DONE", label: "Decided", hint: "Approved or rejected" },
                ],
                value: show,
                onChange: (key: string) => { clearSelection(); setShow(key as typeof show); },
              },
              {
                label: "When",
                icon: "calendar-outline",
                options: DATE_WINDOWS.map((item) => ({ key: item.key, label: item.label })),
                value: when,
                onChange: (key: string) => { clearSelection(); setWhen(key as DateWindow); },
              },
            ]}
          />
          <View style={styles.search}>
            <Field value={query} onChangeText={(value) => { clearSelection(); setQuery(value); }} placeholder="Search by name, lead or note" icon="search" compact surface autoCapitalize="none" />
          </View>
          {show === "PENDING" && items.length ? (
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: allVisibleSelected, disabled: bulkBusy }} accessibilityLabel="Select all shown approvals" onPress={selectVisible} disabled={bulkBusy} style={styles.selectAll}>
              <CheckSquare checked={allVisibleSelected} size={20} />
              <Text variant="smallStrong" color="muted">Select all shown ({items.length})</Text>
            </Pressable>
          ) : null}
          {bulkNotice ? <Text variant="smallStrong" color="success" style={styles.feedback}>{bulkNotice}</Text> : null}
          <View style={styles.feedback}><InlineError message={bulkError} /></View>
        </View>
      }
      ListEmptyComponent={
        query.trim() || when !== "ALL" ? (
          <EmptyState icon="search-outline" title="Nothing matches" message="Try another search or a wider date range." />
        ) : (
          <EmptyState icon="checkmark-done-circle-outline" title={show === "PENDING" ? "All clear" : "Nothing decided yet"} message={show === "PENDING" ? "Nothing is waiting for your approval." : undefined} />
        )
      }
      renderItem={({ item }) => <ApprovalCard item={item} role={user.role} selected={selected.has(itemKey(item))} selectionDisabled={bulkBusy} onToggle={() => toggleSelection(itemKey(item))} onDone={() => { setSelected((current) => { const next = new Set(current); next.delete(itemKey(item)); return next; }); reload(); }} onOpenLead={(leadId) => navigation.navigate("LeadDetail", { leadId })} />}
    />
    {selectedItems.length ? (
      <View style={[styles.bulkBar, { backgroundColor: colors.modal, borderColor: colors.border }]}>
        <View style={styles.bulkTop}>
          <Text variant="bodyStrong" style={styles.flex}>{selectedItems.length} selected</Text>
          <Button label="Clear" variant="ghost" size="sm" disabled={bulkBusy} onPress={clearSelection} />
        </View>
        <View style={styles.bulkActions}>
          <Button label="Reject selected" variant="danger" size="sm" style={styles.flex} loading={bulkMode === "reject"} disabled={bulkBusy} onPress={openReject} />
          <Button label="Approve selected" size="sm" style={styles.flex} loading={bulkMode === "approve"} disabled={bulkBusy} onPress={() => setConfirmBulk(true)} />
        </View>
      </View>
    ) : null}
    <ActionSheet
      visible={confirmBulk}
      title={`Approve ${selectedItems.length} selected request${selectedItems.length === 1 ? "" : "s"}?${selectedItems.some((item) => item.kind === "inventory" && user.role !== "ADMIN") ? " Inventory requests will be pre-approved." : ""}${selectedItems.some((item) => item.kind === "fix") ? " Attendance fixes will be excused." : ""}`}
      onClose={() => setConfirmBulk(false)}
      actions={[{ key: "approve", icon: "checkmark-circle-outline", label: "Approve selected", onPress: () => processSelected(true) }]}
    />
    <Sheet
      visible={rejectOpen}
      title={`Reject ${selectedItems.length} selected request${selectedItems.length === 1 ? "" : "s"}`}
      subtitle={`The same note will be sent with each request.${selectedItems.some((item) => item.kind === "fix") ? " Attendance fixes will receive a warning." : ""}`}
      onClose={() => { if (!bulkBusy) setRejectOpen(false); }}
      footer={
        <View style={styles.bulkActions}>
          <Button label="Cancel" variant="secondary" size="sm" style={styles.flex} onPress={() => setRejectOpen(false)} />
          <Button label="Reject selected" variant="danger" size="sm" style={styles.flex} loading={bulkMode === "reject"} onPress={() => processSelected(false, rejectNote)} />
        </View>
      }
    >
      <Field
        label={selectedItems.some((item) => reasonRequired(item.kind, false)) ? "Reason (required)" : "Note (optional)"}
        placeholder="Tell the requesters why"
        value={rejectNote}
        onChangeText={(value) => { setRejectNote(value); setRejectNoteError(null); }}
        error={rejectNoteError || undefined}
        multiline
        maxLength={500}
      />
    </Sheet>
    </View>
  );
};

const ago = (value?: string) => {
  if (!value) return "";
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 60 * 24) return `${Math.round(minutes / 60)}h`;
  if (minutes < 60 * 48) return "Yesterday";
  return new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

const ApprovalCard = ({ item, role, selected, selectionDisabled, onToggle, onDone, onOpenLead }: { item: ApprovalItem; role: string; selected: boolean; selectionDisabled: boolean; onToggle: () => void; onDone: () => void; onOpenLead: (id: string) => void }) => {
  const { colors } = useTheme();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const meta = KINDS.find((entry) => entry.key === item.kind)!;
  const pending = item.status === "PENDING";

  const act = async (approve: boolean) => {
    if (reasonRequired(item.kind, approve) && !note.trim()) {
      setWriting(true);
      return setError("Add a reason so the requester knows why.");
    }
    setBusy(approve ? "approve" : "reject");
    setError(null);
    try {
      await decide(item, approve, note, role);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card style={[styles.card, selected && { borderColor: colors.primary }]}>
      <View style={styles.top}>
        {pending ? (
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: selected, disabled: selectionDisabled }} accessibilityLabel={`Select ${item.title}`} onPress={onToggle} disabled={selectionDisabled} hitSlop={6} style={styles.selectCard}>
            <CheckSquare checked={selected} size={20} />
          </Pressable>
        ) : null}
        <View style={[styles.kindIcon, { backgroundColor: toneColors(colors, meta.tone).bg }]}>
          <Icon name={meta.icon} size={18} color={toneColors(colors, meta.tone).fg} />
        </View>
        <View style={styles.flex}>
          <View style={styles.titleRow}>
            <Text variant="bodyStrong" style={[styles.flex, styles.title]}>
              {item.title}
            </Text>
            {pending ? (
              <Text variant="tiny" color="faint">
                {ago(item.createdAt)}
              </Text>
            ) : (
              <Badge label={item.status.charAt(0) + item.status.slice(1).toLowerCase()} tone={STATUS_TONE[item.status] || "neutral"} />
            )}
          </View>
          <Text variant="small" color="muted">
            {item.detail}
            {item.note ? ` — “${item.note}”` : ""}
          </Text>
        </View>
      </View>
      {(item.documents || []).map((doc) => (
        <Pressable key={doc.url} accessibilityRole="link" onPress={() => Linking.openURL(mediaUrl(doc.url) || doc.url)} style={styles.doc}>
          <Icon name="document-attach-outline" size={16} color={colors.primary} />
          <Text variant="small" color="primary" numberOfLines={1}>
            {doc.name || "Document"}
          </Text>
        </Pressable>
      ))}
      <View style={styles.by}>
        {item.requestedBy?.name ? <Avatar name={item.requestedBy.name} uri={item.requestedBy.profileImageUrl} size={20} /> : null}
        <Text variant="tiny" color="faint" style={styles.flex}>
          {[item.requestedBy?.name, formatWhen(item.createdAt)].filter(Boolean).join(" · ")}
        </Text>
        {pending && !writing ? (
          <Pressable accessibilityRole="button" onPress={() => setWriting(true)} hitSlop={8}>
            <Text variant="smallStrong" color="primary">
              Note
            </Text>
          </Pressable>
        ) : null}
        {item.leadId ? (
          <Pressable accessibilityRole="link" onPress={() => onOpenLead(item.leadId!)} hitSlop={8}>
            <Text variant="smallStrong" color="primary">
              Open lead
            </Text>
          </Pressable>
        ) : null}
      </View>
      {pending ? (
        <>
          {writing ? <Field value={note} onChangeText={setNote} placeholder="Note for the requester (optional unless rejecting)" multiline maxLength={500} /> : null}
          <InlineError message={error} />
          <View style={styles.actions}>
            <Pressable accessibilityRole="button" onPress={() => act(false)} disabled={Boolean(busy) || selectionDisabled} style={[styles.reject, { borderColor: colors.border }]}>
              <Text variant="bodyStrong" color="danger">
                {busy === "reject" ? "Rejecting…" : item.kind === "fix" ? "Warn" : "Reject"}
              </Text>
            </Pressable>
            <Button
              label={item.kind === "inventory" && role !== "ADMIN" ? "Pre-approve" : item.kind === "fix" ? "Excuse" : "Approve"}
              size="sm"
              style={[styles.flex, styles.approve]}
              loading={busy === "approve"}
              disabled={selectionDisabled}
              onPress={() => act(true)}
            />
          </View>

        </>
      ) : null}
    </Card>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  root: { flex: 1 },
  grow: { flexGrow: 1 },
  list: { paddingVertical: space.lg },
  header: { gap: space.sm, marginBottom: space.md },
  search: { paddingHorizontal: 14 },
  selectAll: { flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start", paddingHorizontal: 16, minHeight: 36 },
  feedback: { marginHorizontal: 16 },
  bulkBar: { gap: 4, marginHorizontal: 14, marginBottom: 8, padding: 8, borderWidth: 1, borderRadius: 16 },
  bulkTop: { flexDirection: "row", alignItems: "center" },
  bulkActions: { flexDirection: "row", gap: 8 },
  chipStrip: { flexGrow: 0 },
  chipScroll: { gap: 6, paddingHorizontal: space.lg, alignItems: "center" },
  toggle: { alignSelf: "flex-end", paddingHorizontal: space.lg },
  approve: { minHeight: 42, height: 42, borderRadius: 12 },
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  title: { fontSize: 14 },
  reject: { flex: 1, height: 42, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  separator: { height: space.sm },
  card: { gap: space.sm, marginHorizontal: space.lg },
  top: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  selectCard: { width: 24, height: 38, justifyContent: "center" },
  kindIcon: { width: 38, height: 38, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  note: { padding: space.sm, borderRadius: 8 },
  doc: { flexDirection: "row", alignItems: "center", gap: 6 },
  by: { flexDirection: "row", alignItems: "center", gap: space.sm },
  actions: { flexDirection: "row", alignItems: "center", gap: 8 },
});
