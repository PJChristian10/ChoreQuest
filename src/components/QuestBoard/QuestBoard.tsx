import { useState } from "react";
import { Sparkles } from "lucide-react";
import { useGameState, useGameDispatch } from "../../state/GameContext.js";
import { QuestCard } from "../QuestCard/index.js";
import { findActiveClaim } from "../../services/questService.js";
import { FilterSortBar } from "../FilterSortBar/FilterSortBar.js";
import { PlayerHero } from "../PlayerHero/PlayerHero.js";
import { PlayerSwitcher } from "../PlayerSwitcher/PlayerSwitcher.js";
import { RewardShop } from "../RewardShop/RewardShop.js";
import { CollectionShelf } from "../CollectionShelf/CollectionShelf.js";
import { collectionStats, playerCollection, showcaseCollectible } from "../../services/collectionService.js";
import { useFamilyNow } from "../../hooks/useFamilyNow.js";
import {
  DEFAULT_FILTER_SORT,
  applyFiltersAndSort,
  getUniqueCategories,
} from "../../utils/questFilters.js";
import type { QuestFilterSortOptions } from "../../utils/questFilters.js";
import styles from "./QuestBoard.module.css";

interface QuestBoardProps {
  activePlayerId: string | null;
  onPlayerSelect: (playerId: string) => void;
  onExit: () => void;
}

export function QuestBoard({
  activePlayerId,
  onPlayerSelect,
  onExit,
}: QuestBoardProps): React.JSX.Element | null {
  const state = useGameState();
  const dispatch = useGameDispatch();
  const [filterSortOptions, setFilterSortOptions] =
    useState<QuestFilterSortOptions>(DEFAULT_FILTER_SORT);
  const [showRewardShop, setShowRewardShop] = useState(false);
  const [showCollection, setShowCollection] = useState(false);
  // Re-renders at midnight (US Eastern) so daily chores come back on their own.
  const now = useFamilyNow();

  // No player selected — show player selection screen
  if (activePlayerId === null) {
    return (
      <section aria-label="Select a player" className={styles.selectionScreen}>
        <h1 className={styles.selectionHeading}>Who&apos;s playing?</h1>
        <PlayerSwitcher
          players={state.players}
          activePlayerId={null}
          onSelect={onPlayerSelect}
        />
      </section>
    );
  }

  const activePlayer = state.players.find((p) => p.id === activePlayerId);
  if (activePlayer === undefined) {
    return null;
  }

  if (showRewardShop) {
    return (
      <RewardShop
        activePlayerId={activePlayerId}
        onBack={() => setShowRewardShop(false)}
      />
    );
  }

  const stats = collectionStats(activePlayer, state.claims, state.redemptions);
  const collection = playerCollection(stats);
  const earnedCount = collection.filter((e) => e.earned).length;

  const activeQuests = state.quests.filter((q) => q.isActive !== false);
  // Chores already finished this period sink below the ones still to do
  // (stable, so the chosen sort order holds within each group). Chores waiting
  // for approval stay put, so a card doesn't jump away the moment it's tapped.
  const visibleQuests = applyFiltersAndSort(activeQuests, filterSortOptions)
    .map((quest) => ({ quest, activeClaim: findActiveClaim(state.claims, quest, activePlayerId, now) }))
    .sort((a, b) => Number(a.activeClaim?.status === "approved") - Number(b.activeClaim?.status === "approved"));
  const availableCategories = getUniqueCategories(activeQuests);

  return (
    <div className={styles.board}>
      <div className={styles.topBar}>
        <PlayerHero
          player={activePlayer}
          onExit={onExit}
          showcase={showcaseCollectible(stats)}
          onAvatarChange={(avatar) =>
            dispatch({ type: "SET_PLAYER_AVATAR", playerId: activePlayerId, avatar })
          }
        />
      </div>

      <div className={styles.actions}>
        <button
          aria-label={`Open my collection, ${earnedCount} of ${collection.length} collected`}
          onClick={() => setShowCollection(true)}
          className={styles.collectionButton}
        >
          <Sparkles size={18} aria-hidden="true" />
          <span className={styles.collectionLabel}>Collection</span>
          <span className={styles.collectionCount}>
            {earnedCount}/{collection.length}
          </span>
        </button>
        <button
          aria-label="Open Reward Shop"
          onClick={() => setShowRewardShop(true)}
          className={styles.shopButton}
        >
          Reward Shop
        </button>
      </div>

      <div className={styles.filters}>
        <FilterSortBar
          options={filterSortOptions}
          onChange={setFilterSortOptions}
          availableCategories={availableCategories}
        />
      </div>

      {visibleQuests.length === 0 && (
        <p className={styles.emptyMessage}>
          {activeQuests.length === 0
            ? "No quests yet. Ask a parent to add some!"
            : "No quests match these filters."}
        </p>
      )}

      <div className={styles.questGrid}>
        <ul aria-label="Quest board" className={styles.questList}>
          {visibleQuests.map(({ quest: q, activeClaim }) => {
            return (
              <li key={q.id}>
                <QuestCard
                  quest={q}
                  player={activePlayer}
                  activeClaim={activeClaim}
                  onClaim={(id) =>
                    dispatch({
                      type: "CLAIM_QUEST",
                      questId: id,
                      playerId: activePlayerId,
                      now: new Date(),
                    })
                  }
                />
              </li>
            );
          })}
        </ul>
      </div>

      <div className={styles.switcherWrapper}>
        <PlayerSwitcher
          players={state.players}
          activePlayerId={activePlayerId}
          onSelect={onPlayerSelect}
        />
      </div>

      {showCollection && (
        <CollectionShelf
          playerName={activePlayer.name}
          entries={collection}
          onClose={() => setShowCollection(false)}
        />
      )}
    </div>
  );
}
