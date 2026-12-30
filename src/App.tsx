/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { BoardModal } from './components/BoardModal';
import { BoardWorkspace } from './components/BoardWorkspace';
import { CardModal } from './components/CardModal';
import { DocsView } from './components/DocsView';
import { PluginManagerView } from './components/PluginManagerView';
import { SourceExplorerView } from './components/SourceExplorerView';
import { TopBar } from './components/TopBar';
import { ALL_APPLET_SOURCE_FILES } from './data/appletSources';
import { INITIAL_BOARDS, INITIAL_GOA_ACCOUNT, INITIAL_PLUGINS } from './data/initialBoard';
import { TRANSLATIONS } from './i18n/translations';
import type {
  AppletPlugin,
  AppView,
  DeckBoard,
  DeckCard,
  DeckLabel,
  GoaAccountInfo,
  GoaConnectionState,
  LanguageCode,
  ThemeMode,
} from './types/applet';
import { buildAppletTarGz, triggerBlobDownload } from './utils/tarExport';

interface ToastNotice {
  id: number;
  title: string;
  body?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  });
  const [language, setLanguage] = useState<LanguageCode>('de');
  const [activeView, setActiveView] = useState<AppView>('board');

  const [boards, setBoards] = useState<DeckBoard[]>(INITIAL_BOARDS);
  const [activeBoardId, setActiveBoardId] = useState<number>(INITIAL_BOARDS[0].id);
  const [groupedStackIdsByBoard, setGroupedStackIdsByBoard] = useState<Record<number, number[]>>({});
  const [clarifyCardIds, setClarifyCardIds] = useState<number[]>(() => {
    try {
      const raw = window.localStorage.getItem('deck-kanban-clarify-cards');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((x): x is number => typeof x === 'number') : [];
    } catch {
      return [];
    }
  });
  const [goaAccount, setGoaAccount] = useState<GoaAccountInfo>(INITIAL_GOA_ACCOUNT);
  const [connectionState, setConnectionState] = useState<GoaConnectionState>('connected');
  const [plugins, setPlugins] = useState<AppletPlugin[]>(INITIAL_PLUGINS);

  const [selectedSourcePath, setSelectedSourcePath] = useState<string>(
    ALL_APPLET_SOURCE_FILES[0].path
  );
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const [modalState, setModalState] = useState<{
    open: boolean;
    card: DeckCard | null;
    defaultStackId: number;
  }>({
    open: false,
    card: null,
    defaultStackId: INITIAL_BOARDS[0].stacks[0].id,
  });

  const [boardModalState, setBoardModalState] = useState<{
    open: boolean;
    board: DeckBoard | null;
  }>({
    open: false,
    board: null,
  });

  const t = TRANSLATIONS[language];

  // Sync Tailwind v4 `.dark` class with document root for Mint-Y Light/Dark parity.
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  useEffect(() => {
    try {
      window.localStorage.setItem('deck-kanban-clarify-cards', JSON.stringify(clarifyCardIds));
    } catch {
      // Ignore storage quota issues in restricted preview frames.
    }
  }, [clarifyCardIds]);

  const showToast = useCallback(
    (title: string, body?: string, action?: { label: string; onClick: () => void }) => {
      const id = Date.now();
      setToast({
        id,
        title,
        body,
        actionLabel: action?.label,
        onAction: action?.onClick,
      });
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const duration = toast.onAction ? 7000 : 4000;
    const timer = window.setTimeout(() => setToast(null), duration);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const handleExportArchive = useCallback(async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const { blob, filename } = await buildAppletTarGz(ALL_APPLET_SOURCE_FILES);
      triggerBlobDownload(blob, filename);
      showToast(filename, t.toast.exported);
    } finally {
      setIsExporting(false);
    }
  }, [isExporting, showToast, t.toast.exported]);

  const handleSyncNow = useCallback(() => {
    if (connectionState === 'unconfigured' || connectionState === 'syncing') return;
    const previousState = connectionState;
    setConnectionState('syncing');

    window.setTimeout(() => {
      setGoaAccount((prev) => ({
        ...prev,
        lastSyncIso: new Date().toISOString(),
        etagHits: prev.etagHits + 1,
      }));
      setConnectionState(previousState === 'offline_cache' ? 'connected' : previousState);

      const notifierEnabled = plugins.some((p) => p.id === 'due_date_notifier' && p.enabled);
      if (notifierEnabled) {
        showToast(t.toast.synced, t.toast.dueAlertBody);
      } else {
        showToast(t.toast.synced);
      }
    }, 450);
  }, [connectionState, plugins, showToast, t.toast.dueAlertBody, t.toast.synced]);

  const handleMoveCard = useCallback(
    (
      cardId: number,
      targetStackId: number,
      targetOrder?: number,
      targetClarify?: boolean
    ) => {
      let moved = false;
      let targetCountAfterMove = 0;
      let targetStackTitle = '';
      let targetWipLimit = 0;
      const wasClarify = clarifyCardIds.includes(cardId);
      let clarifyChanged = false;

      setBoards((prevBoards) =>
        prevBoards.map((board) => {
          if (board.id !== activeBoardId) return board;
          const movingCard = board.cards.find((c) => c.id === cardId);
          if (!movingCard) return board;

          const sourceStackId = movingCard.stackId;
          const nowIso = new Date().toISOString();

          if (sourceStackId === targetStackId) {
            const stackCards = board.cards
              .filter((c) => !c.archived && c.stackId === sourceStackId)
              .sort((a, b) => a.order - b.order);
            const currentIdx = stackCards.findIndex((c) => c.id === cardId);
            if (currentIdx < 0) return board;
            const remaining = stackCards.filter((c) => c.id !== cardId);
            const desiredIdx =
              targetOrder === undefined
                ? remaining.length
                : Math.max(0, Math.min(targetOrder, remaining.length));

            if (targetClarify !== undefined && targetClarify !== wasClarify) {
              clarifyChanged = true;
            }
            if (desiredIdx === currentIdx && !clarifyChanged) return board;

            moved = true;
            const reordered = remaining.slice();
            reordered.splice(desiredIdx, 0, { ...movingCard, lastModified: nowIso });
            const orderMap = new Map(reordered.map((c, idx) => [c.id, idx]));

            return {
              ...board,
              cards: board.cards.map((c) =>
                orderMap.has(c.id)
                  ? { ...c, order: orderMap.get(c.id)!, lastModified: c.id === cardId ? nowIso : c.lastModified }
                  : c
              ),
            };
          }

          moved = true;
          const targetStack = board.stacks.find((s) => s.id === targetStackId);
          targetStackTitle = targetStack?.title ?? '';
          targetWipLimit = targetStack?.wipLimit ?? 0;

          const sourceRemaining = board.cards
            .filter((c) => !c.archived && c.stackId === sourceStackId && c.id !== cardId)
            .sort((a, b) => a.order - b.order);
          const targetExisting = board.cards
            .filter((c) => !c.archived && c.stackId === targetStackId)
            .sort((a, b) => a.order - b.order);

          const insertIdx =
            targetOrder === undefined
              ? targetExisting.length
              : Math.max(0, Math.min(targetOrder, targetExisting.length));

          const targetReordered = targetExisting.slice();
          targetReordered.splice(insertIdx, 0, {
            ...movingCard,
            stackId: targetStackId,
            lastModified: nowIso,
          });
          targetCountAfterMove = targetReordered.length;

          const orderMap = new Map<number, number>();
          sourceRemaining.forEach((c, idx) => orderMap.set(c.id, idx));
          targetReordered.forEach((c, idx) => orderMap.set(c.id, idx));

          return {
            ...board,
            cards: board.cards.map((c) => {
              if (c.id === cardId) {
                return {
                  ...c,
                  stackId: targetStackId,
                  order: orderMap.get(c.id) ?? 0,
                  lastModified: nowIso,
                };
              }
              if (orderMap.has(c.id)) {
                return { ...c, order: orderMap.get(c.id)! };
              }
              return c;
            }),
          };
        })
      );

      if (targetClarify === true) {
        setClarifyCardIds((prev) => (prev.includes(cardId) ? prev : [...prev, cardId]));
      } else if (targetClarify === false || (moved && targetClarify === undefined)) {
        setClarifyCardIds((prev) => (prev.includes(cardId) ? prev.filter((id) => id !== cardId) : prev));
      }

      if (!moved && !clarifyChanged) return;

      const wipPlugin = plugins.find((p) => p.id === 'wip_limits');
      if (wipPlugin?.enabled && targetWipLimit > 0 && targetCountAfterMove > targetWipLimit) {
        showToast(t.toast.wipGuard, `${targetStackTitle}: ${targetCountAfterMove}/${targetWipLimit}`);
      } else {
        showToast(t.toast.movedCard);
      }
    },
    [activeBoardId, clarifyCardIds, plugins, showToast, t.toast.movedCard, t.toast.wipGuard]
  );

  const handleMoveCardToBoard = useCallback(
    (cardId: number, targetBoardId: number, targetStackId?: number) => {
      if (targetBoardId === activeBoardId) {
        if (targetStackId !== undefined) {
          handleMoveCard(cardId, targetStackId);
        }
        return;
      }

      const sourceBoard = boards.find((b) => b.id === activeBoardId);
      const targetBoard = boards.find((b) => b.id === targetBoardId);
      if (!sourceBoard || !targetBoard) return;
      const card = sourceBoard.cards.find((c) => c.id === cardId);
      if (!card) return;

      const sortedTargetStacks = targetBoard.stacks.slice().sort((a, b) => a.order - b.order);
      const resolvedStackId = targetStackId ?? sortedTargetStacks[0]?.id;
      if (resolvedStackId === undefined) return;

      const nowIso = new Date().toISOString();
      setBoards((prev) =>
        prev.map((board) => {
          if (board.id === activeBoardId) {
            return {
              ...board,
              cards: board.cards.filter((c) => c.id !== cardId),
            };
          }
          if (board.id === targetBoardId) {
            const maxId = board.cards.reduce((max, c) => Math.max(max, c.id), 3000);
            const targetCount = board.cards.filter(
              (c) => !c.archived && c.stackId === resolvedStackId
            ).length;
            const migratedCard: DeckCard = {
              ...card,
              id: maxId + 1,
              stackId: resolvedStackId,
              order: targetCount,
              labels: [],
              lastModified: nowIso,
            };
            return {
              ...board,
              cards: [...board.cards, migratedCard],
            };
          }
          return board;
        })
      );
      showToast(t.toast.movedCardToBoard, targetBoard.title);
    },
    [activeBoardId, boards, handleMoveCard, showToast, t.toast.movedCardToBoard]
  );

  const handleSaveCard = useCallback(
    (payload: {
      id?: number;
      title: string;
      description: string;
      boardId: number;
      stackId: number;
      startdate: string | null;
      duedate: string | null;
      assignee: string;
      labels: DeckLabel[];
    }) => {
      const nowIso = new Date().toISOString();
      const targetBoardId = payload.boardId;

      // Cross-board card relocation when editing an existing card and choosing another board.
      if (payload.id !== undefined && targetBoardId !== activeBoardId) {
        const targetBoard = boards.find((b) => b.id === targetBoardId);
        setBoards((prevBoards) =>
          prevBoards.map((board) => {
            if (board.id === activeBoardId) {
              return {
                ...board,
                cards: board.cards.filter((c) => c.id !== payload.id),
              };
            }
            if (board.id === targetBoardId) {
              const maxId = board.cards.reduce((max, c) => Math.max(max, c.id), 3000);
              const stackCardCount = board.cards.filter(
                (c) => !c.archived && c.stackId === payload.stackId
              ).length;
              const movedCard: DeckCard = {
                id: maxId + 1,
                title: payload.title,
                description: payload.description,
                stackId: payload.stackId,
                order: stackCardCount,
                startdate: payload.startdate,
                duedate: payload.duedate,
                labels: payload.labels,
                assignee: payload.assignee,
                archived: false,
                lastModified: nowIso,
                etag: `"${(maxId + 1).toString(16)}"`,
              };
              return {
                ...board,
                cards: [...board.cards, movedCard],
              };
            }
            return board;
          })
        );
        if (targetBoard) {
          showToast(t.toast.movedCardToBoard, targetBoard.title);
        }
        setModalState((prev) => ({ ...prev, open: false, card: null }));
        return;
      }

      setBoards((prevBoards) =>
        prevBoards.map((board) => {
          if (board.id !== targetBoardId) return board;
          if (payload.id !== undefined) {
            return {
              ...board,
              cards: board.cards.map((c) =>
                c.id === payload.id
                  ? {
                      ...c,
                      title: payload.title,
                      description: payload.description,
                      stackId: payload.stackId,
                      startdate: payload.startdate,
                      duedate: payload.duedate,
                      assignee: payload.assignee,
                      labels: payload.labels,
                      lastModified: nowIso,
                    }
                  : c
              ),
            };
          }

          const maxId = board.cards.reduce((max, c) => Math.max(max, c.id), 3000);
          const stackCardCount = board.cards.filter(
            (c) => !c.archived && c.stackId === payload.stackId
          ).length;
          const newCard: DeckCard = {
            id: maxId + 1,
            title: payload.title,
            description: payload.description,
            stackId: payload.stackId,
            order: stackCardCount,
            startdate: payload.startdate,
            duedate: payload.duedate,
            labels: payload.labels,
            assignee: payload.assignee,
            archived: false,
            lastModified: nowIso,
            etag: `"${(maxId + 1).toString(16)}"`,
          };
          return {
            ...board,
            cards: [...board.cards, newCard],
          };
        })
      );
      setModalState((prev) => ({ ...prev, open: false, card: null }));
    },
    [activeBoardId, boards, showToast, t.toast.movedCardToBoard]
  );

  const handleArchiveCard = useCallback(
    (cardId: number) => {
      setBoards((prevBoards) =>
        prevBoards.map((board) =>
          board.id !== activeBoardId
            ? board
            : {
                ...board,
                cards: board.cards.map((c) => (c.id === cardId ? { ...c, archived: true } : c)),
              }
        )
      );
      setModalState((prev) => ({ ...prev, open: false, card: null }));
    },
    [activeBoardId]
  );

  const handleSaveBoard = useCallback(
    (payload: { id?: number; title: string; color: string; archived?: boolean }) => {
      if (payload.id !== undefined) {
        setBoards((prev) =>
          prev.map((b) =>
            b.id === payload.id
              ? {
                  ...b,
                  title: payload.title,
                  color: payload.color,
                  archived: Boolean(payload.archived),
                }
              : b
          )
        );
        showToast(t.toast.boardUpdated);
      } else {
        const nextBoardId = boards.reduce((max, b) => Math.max(max, b.id), 100) + 1;
        const baseStackId = nextBoardId * 100;
        const newBoard: DeckBoard = {
          id: nextBoardId,
          title: payload.title,
          color: payload.color,
          owner: 'mirko',
          archived: false,
          labels:
            language === 'de'
              ? [
                  { id: baseStackId + 1, title: 'Erledigt', color: '#31CC7C' },
                  { id: baseStackId + 2, title: 'Zu überprüfen', color: '#317CCC' },
                  { id: baseStackId + 3, title: 'Handlungsbedarf', color: '#FF7A66' },
                  { id: baseStackId + 4, title: 'Später', color: '#F1DB50' },
                ]
              : [
                  { id: baseStackId + 1, title: 'Finished', color: '#31CC7C' },
                  { id: baseStackId + 2, title: 'To review', color: '#317CCC' },
                  { id: baseStackId + 3, title: 'Action needed', color: '#FF7A66' },
                  { id: baseStackId + 4, title: 'Later', color: '#F1DB50' },
                ],
          stacks: [
            { id: baseStackId + 10, title: 'To Do', order: 0 },
            { id: baseStackId + 11, title: 'In Progress', order: 1, wipLimit: 3 },
            { id: baseStackId + 12, title: 'Done', order: 2 },
          ],
          cards: [],
        };
        setBoards((prev) => [...prev, newBoard]);
        setActiveBoardId(nextBoardId);
        showToast(t.toast.boardCreated);
      }
      setBoardModalState({ open: false, board: null });
    },
    [boards, language, showToast, t.toast.boardCreated, t.toast.boardUpdated]
  );

  const handleCreateBoardLabel = useCallback(
    (boardId: number, title: string, color: string): DeckLabel => {
      const cleanedTitle = title.trim();
      const normalizedHex = color.startsWith('#') ? color.toUpperCase() : `#${color.toUpperCase()}`;
      const targetBoard = boards.find((b) => b.id === boardId);
      const existing = targetBoard?.labels.find(
        (lbl) => lbl.title.toLowerCase() === cleanedTitle.toLowerCase()
      );
      if (existing) {
        return existing;
      }

      const maxLabelId = boards.reduce(
        (max, b) => b.labels.reduce((m, l) => Math.max(m, l.id), max),
        500
      );
      const newLabel: DeckLabel = {
        id: maxLabelId + 1,
        title: cleanedTitle,
        color: normalizedHex,
      };
      setBoards((prev) =>
        prev.map((board) =>
          board.id !== boardId ? board : { ...board, labels: [...board.labels, newLabel] }
        )
      );
      showToast(t.toast.labelCreated, cleanedTitle);
      return newLabel;
    },
    [boards, showToast, t.toast.labelCreated]
  );

  const handleDeleteBoard = useCallback(
    (boardId: number) => {
      const deletedBoard = boards.find((b) => b.id === boardId);
      if (!deletedBoard) return;

      const remaining = boards.filter((b) => b.id !== boardId);
      setBoards(remaining);
      if (activeBoardId === boardId) {
        const fallback = remaining.find((b) => !b.archived) ?? remaining[0];
        if (fallback) {
          setActiveBoardId(fallback.id);
        }
      }
      setBoardModalState({ open: false, board: null });

      showToast(t.toast.boardDeleted, deletedBoard.title, {
        label: t.toast.undoAction,
        onClick: () => {
          setBoards((prev) =>
            prev.some((b) => b.id === deletedBoard.id) ? prev : [...prev, deletedBoard]
          );
          setActiveBoardId(deletedBoard.id);
          showToast(t.toast.boardRestored, deletedBoard.title);
        },
      });
    },
    [
      activeBoardId,
      boards,
      showToast,
      t.toast.boardDeleted,
      t.toast.boardRestored,
      t.toast.undoAction,
    ]
  );

  const handleCreateStack = useCallback(
    (title: string, wipLimit?: number) => {
      const normalizedWip = wipLimit && wipLimit > 0 ? Math.floor(wipLimit) : undefined;
      setBoards((prev) =>
        prev.map((board) => {
          if (board.id !== activeBoardId) return board;
          const maxStackId = board.stacks.reduce((max, s) => Math.max(max, s.id), board.id * 10);
          const nextOrder =
            board.stacks.reduce((max, s) => Math.max(max, s.order), -1) + 1;
          return {
            ...board,
            stacks: [
              ...board.stacks,
              { id: maxStackId + 1, title, order: nextOrder, wipLimit: normalizedWip },
            ],
          };
        })
      );
      showToast(t.toast.stackCreated, title);
    },
    [activeBoardId, showToast, t.toast.stackCreated]
  );

  const handleRenameStack = useCallback(
    (stackId: number, newTitle: string, wipLimit?: number) => {
      const normalizedWip = wipLimit && wipLimit > 0 ? Math.floor(wipLimit) : undefined;
      setBoards((prev) =>
        prev.map((board) =>
          board.id !== activeBoardId
            ? board
            : {
                ...board,
                stacks: board.stacks.map((s) =>
                  s.id === stackId ? { ...s, title: newTitle, wipLimit: normalizedWip } : s
                ),
              }
        )
      );
      showToast(t.toast.stackUpdated, newTitle);
    },
    [activeBoardId, showToast, t.toast.stackUpdated]
  );

  const handleMoveBoard = useCallback(
    (sourceBoardId: number, targetBoardId: number, insertSlot?: number) => {
      setBoards((prev) => {
        const sourceIdx = prev.findIndex((b) => b.id === sourceBoardId);
        if (sourceIdx < 0) return prev;
        if (insertSlot !== undefined) {
          const remaining = prev.filter((b) => b.id !== sourceBoardId);
          const targetIdx = Math.max(
            0,
            Math.min(remaining.length, insertSlot - (sourceIdx < insertSlot ? 1 : 0))
          );
          if (targetIdx === sourceIdx) return prev;
          const copy = remaining.slice();
          copy.splice(targetIdx, 0, prev[sourceIdx]);
          return copy;
        }
        if (sourceBoardId === targetBoardId) return prev;
        const targetIdx = prev.findIndex((b) => b.id === targetBoardId);
        if (targetIdx < 0) return prev;
        const copy = prev.slice();
        const [moved] = copy.splice(sourceIdx, 1);
        copy.splice(targetIdx, 0, moved);
        return copy;
      });
    },
    []
  );

  const handleParkStack = useCallback(
    (stackId: number, insertSlot?: number) => {
      setGroupedStackIdsByBoard((prev) => {
        const current = prev[activeBoardId] ?? [];
        const srcIdx = current.indexOf(stackId);
        const remaining = current.filter((id) => id !== stackId);
        if (insertSlot === undefined) {
          if (srcIdx >= 0) return prev;
          return { ...prev, [activeBoardId]: [...remaining, stackId] };
        }
        const adjusted =
          srcIdx >= 0
            ? Math.max(0, Math.min(remaining.length, insertSlot - (srcIdx < insertSlot ? 1 : 0)))
            : Math.max(0, Math.min(remaining.length, insertSlot));
        if (srcIdx >= 0 && adjusted === srcIdx) return prev;
        const next = remaining.slice();
        next.splice(adjusted, 0, stackId);
        return { ...prev, [activeBoardId]: next };
      });
    },
    [activeBoardId]
  );

  const handleUnparkStack = useCallback(
    (stackId: number, insertSlot?: number) => {
      const currentGrouped = groupedStackIdsByBoard[activeBoardId] ?? [];
      const remainingGrouped = currentGrouped.filter((id) => id !== stackId);
      setGroupedStackIdsByBoard((prev) => ({
        ...prev,
        [activeBoardId]: (prev[activeBoardId] ?? []).filter((id) => id !== stackId),
      }));

      if (insertSlot !== undefined) {
        const groupedSet = new Set(remainingGrouped);
        setBoards((prev) =>
          prev.map((board) => {
            if (board.id !== activeBoardId) return board;
            const sorted = board.stacks.slice().sort((a, b) => a.order - b.order);
            const movingStack = sorted.find((s) => s.id === stackId);
            if (!movingStack) return board;
            const mainStacks = sorted.filter((s) => s.id !== stackId && !groupedSet.has(s.id));
            const groupedStacks = sorted.filter((s) => s.id !== stackId && groupedSet.has(s.id));
            const slot = Math.max(0, Math.min(mainStacks.length, insertSlot));
            const nextMain = mainStacks.slice();
            nextMain.splice(slot, 0, movingStack);
            return {
              ...board,
              stacks: [...nextMain, ...groupedStacks].map((stack, order) => ({ ...stack, order })),
            };
          })
        );
      }
    },
    [activeBoardId, groupedStackIdsByBoard]
  );

  const handleMoveStack = useCallback(
    (sourceStackId: number, targetStackId: number, insertSlot?: number) => {
      const currentGrouped = groupedStackIdsByBoard[activeBoardId] ?? [];
      if (currentGrouped.includes(sourceStackId)) {
        handleUnparkStack(sourceStackId, insertSlot);
        showToast(t.toast.stackUpdated);
        return;
      }

      const groupedSet = new Set(currentGrouped);
      let changed = false;
      setBoards((prev) =>
        prev.map((board) => {
          if (board.id !== activeBoardId) return board;
          const sorted = board.stacks.slice().sort((a, b) => a.order - b.order);
          const mainSorted = sorted.filter((s) => !groupedSet.has(s.id));
          const groupedSorted = sorted.filter((s) => groupedSet.has(s.id));
          const sourceIdx = mainSorted.findIndex((s) => s.id === sourceStackId);
          if (sourceIdx < 0) return board;

          if (insertSlot !== undefined) {
            const remaining = mainSorted.filter((s) => s.id !== sourceStackId);
            const targetIdx = Math.max(
              0,
              Math.min(remaining.length, insertSlot - (sourceIdx < insertSlot ? 1 : 0))
            );
            if (targetIdx === sourceIdx) return board;
            changed = true;
            const copy = remaining.slice();
            copy.splice(targetIdx, 0, mainSorted[sourceIdx]);
            return {
              ...board,
              stacks: [...copy, ...groupedSorted].map((stack, order) => ({ ...stack, order })),
            };
          }

          const targetIdx = mainSorted.findIndex((s) => s.id === targetStackId);
          if (targetIdx < 0 || sourceIdx === targetIdx) return board;
          changed = true;
          const copy = mainSorted.slice();
          const [moved] = copy.splice(sourceIdx, 1);
          copy.splice(targetIdx, 0, moved);
          return {
            ...board,
            stacks: [...copy, ...groupedSorted].map((stack, order) => ({ ...stack, order })),
          };
        })
      );
      if (changed) {
        showToast(t.toast.stackUpdated);
      }
    },
    [activeBoardId, groupedStackIdsByBoard, handleUnparkStack, showToast, t.toast.stackUpdated]
  );

  const handleDeleteStack = useCallback(
    (stackId: number) => {
      setGroupedStackIdsByBoard((prev) => ({
        ...prev,
        [activeBoardId]: (prev[activeBoardId] ?? []).filter((id) => id !== stackId),
      }));
      setBoards((prev) =>
        prev.map((board) => {
          if (board.id !== activeBoardId) return board;
          return {
            ...board,
            stacks: board.stacks.filter((s) => s.id !== stackId),
            cards: board.cards.filter((c) => c.stackId !== stackId),
          };
        })
      );
      showToast(t.toast.stackDeleted);
    },
    [activeBoardId, showToast, t.toast.stackDeleted]
  );

  const handleTogglePlugin = useCallback((pluginId: string) => {
    setPlugins((prev) =>
      prev.map((p) => (p.id === pluginId ? { ...p, enabled: !p.enabled } : p))
    );
  }, []);

  const handleUpdatePluginConfig = useCallback(
    (pluginId: string, patch: NonNullable<AppletPlugin['config']>) => {
      setPlugins((prev) =>
        prev.map((p) =>
          p.id === pluginId ? { ...p, config: { ...(p.config ?? {}), ...patch } } : p
        )
      );
    },
    []
  );

  const handleOpenSourceFile = useCallback((path: string) => {
    setSelectedSourcePath(path);
    setActiveView('source');
  }, []);

  const activeBoard = boards.find((b) => b.id === activeBoardId) ?? boards[0];
  const markdownPluginEnabled = plugins.some((p) => p.id === 'markdown_preview' && p.enabled);

  return (
    <div className="min-h-screen bg-[#F5F6F7] dark:bg-[#1E1F22] text-[#232629] dark:text-[#F0F2F5] transition-colors">
      <TopBar
        activeView={activeView}
        onSelectView={setActiveView}
        onExportArchive={handleExportArchive}
        isExporting={isExporting}
        t={t}
      />

      {activeView === 'board' && (
        <BoardWorkspace
          boards={boards}
          activeBoardId={activeBoardId}
          onSelectBoard={setActiveBoardId}
          goaAccount={goaAccount}
          connectionState={connectionState}
          onChangeConnectionState={setConnectionState}
          theme={theme}
          onToggleTheme={setTheme}
          language={language}
          onChangeLanguage={setLanguage}
          plugins={plugins}
          onOpenPluginsView={() => setActiveView('plugins')}
          onSyncNow={handleSyncNow}
          onMoveCard={handleMoveCard}
          onMoveCardToBoard={handleMoveCardToBoard}
          onOpenCreateCard={(stackId) =>
            setModalState({ open: true, card: null, defaultStackId: stackId })
          }
          onOpenEditCard={(card) =>
            setModalState({ open: true, card, defaultStackId: card.stackId })
          }
          onOpenCreateBoard={() => setBoardModalState({ open: true, board: null })}
          onOpenEditBoard={(board) => setBoardModalState({ open: true, board })}
          onMoveBoard={handleMoveBoard}
          onCreateStack={handleCreateStack}
          onRenameStack={handleRenameStack}
          onMoveStack={handleMoveStack}
          onDeleteStack={handleDeleteStack}
          groupedStackIds={groupedStackIdsByBoard[activeBoardId] ?? []}
          clarifyCardIds={clarifyCardIds}
          onParkStack={handleParkStack}
          onUnparkStack={handleUnparkStack}
          t={t}
        />
      )}

      {activeView === 'plugins' && (
        <PluginManagerView
          plugins={plugins}
          language={language}
          onTogglePlugin={handleTogglePlugin}
          onUpdatePluginConfig={handleUpdatePluginConfig}
          onOpenSourceFile={handleOpenSourceFile}
          onTestDueNotification={() =>
            showToast(t.plugins.notificationTitle, t.plugins.notificationBody)
          }
          t={t}
        />
      )}

      {activeView === 'source' && (
        <SourceExplorerView
          files={ALL_APPLET_SOURCE_FILES}
          selectedPath={selectedSourcePath}
          onSelectPath={setSelectedSourcePath}
          onExportBundle={handleExportArchive}
          t={t}
        />
      )}

      {activeView === 'docs' && (
        <DocsView
          onOpenSourceFile={handleOpenSourceFile}
          onExportBundle={handleExportArchive}
        />
      )}

      {modalState.open && activeBoard && (
        <CardModal
          card={modalState.card}
          activeBoardId={activeBoard.id}
          boards={boards.filter((b) => !b.archived || b.id === activeBoard.id)}
          defaultStackId={modalState.defaultStackId}
          markdownPluginEnabled={markdownPluginEnabled}
          onSave={handleSaveCard}
          onCreateLabel={handleCreateBoardLabel}
          onArchive={modalState.card ? handleArchiveCard : undefined}
          onClose={() => setModalState((prev) => ({ ...prev, open: false, card: null }))}
          t={t}
        />
      )}

      {boardModalState.open && (
        <BoardModal
          board={boardModalState.board}
          onSave={handleSaveBoard}
          onDelete={boardModalState.board ? handleDeleteBoard : undefined}
          onClose={() => setBoardModalState({ open: false, board: null })}
          t={t}
        />
      )}

      {/* Non-blocking desktop notification toast (supports Undo Delete) */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-14 right-5 z-50 max-w-sm bg-white dark:bg-[#2B2D30] border border-[#D9DDE2] dark:border-[#3E4249] rounded-lg px-4 py-3 shadow-lg flex items-start gap-3"
        >
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-[#232629] dark:text-[#F0F2F5]">
              {toast.title}
            </p>
            {toast.body && (
              <p className="text-xs text-[#5C636B] dark:text-[#A0A6AF] mt-0.5">{toast.body}</p>
            )}
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                onClick={toast.onAction}
                className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#35A854] dark:text-[#44B863] hover:underline cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>{toast.actionLabel}</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Close notification"
            className="text-[#7D8590] hover:text-[#232629] dark:hover:text-[#F0F2F5] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
