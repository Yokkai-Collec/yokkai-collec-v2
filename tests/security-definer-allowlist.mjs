// Exact overloads and roles only. Every addition requires an access justification.
export const ownerOnly = [
  "public.stamp_mystery_special_edition()", // Trigger only, records immutable provenance.
  "public.mystery_v2_rates(text, integer, integer)", // Internal V2 settlement and display rules.
  "public.open_mystery_v2(uuid)", // Creator under the existing event lock.
  "public.close_mystery_v2(uuid)", // Internal draw only, under the settlement lock.
  "public.award_mystery_v2(uuid, uuid, jsonb)", // Only authorized settlement and choice paths can mint.
  "public.resolve_mystery_v2(uuid, uuid, integer)", // Private decision under the auction lock.
  "public.expire_mystery_choices()", // Cron owner only, never takes input from a player.
  "public.mystery_v2_payload(uuid)", // Only via the existing authorized auction read.
  "public.on_category_catalogue_change()", // Trigger recalculates trusted category counts.
  "public.unlock_category_title()", // Trigger on actual catalogue completions only.
  "public.settle_prestige_reward()", // Trigger credits a verified stage once per player and binder.
  "public.refresh_completion_titles()", // Builds metadata from canonical links, never callable by players.
  "public.on_completion_catalogue_refresh()", // Cache refresh trigger only.
  "public.on_cards_check_completion_titles()", // Ownership trigger only, no client grants.
  "public.reconcile_completion_titles()", // Score refresh trigger only, no client grants.
  "public.sync_discord_commerce()", // Trigger only, maintains private permissions on signup and link changes.
  "public.guard_discord_unlink()", // Private trigger protecting transactions in progress.
  "public.guard_discord_link()", // Trigger only, enforces unique verified Discord ownership.
  "public.guard_discord_commerce()", // Trigger only, checks both participants or the seller.
  "public.cancel_acquired_requests()", // Deferred inventory trigger for opted-in exact editions only.
  "public.refund_unavailable_market_requests()", // Inventory trigger only; refund the buyer once when the last eligible copy disappears.
  "public.lock_market_request_accounts(uuid[])", // Shared account-deletion fences precede request/profile/card locks.
  "public.refund_deleting_market_requests()", // Deletion-fence trigger refunds before the account is marked deleted.
  "public.lock_trade_offer_inventory()", // Trade admission trigger: revalidates ownership under existing profile/card locks.
  "public.close_market_request(uuid, text)", // Private transactional refund, reached only through authorized cancel/create/expiry.
  "public.expire_market_requests()", // Owner cron only; bounded and idempotent refund worker.
  "public.market_request_notification_details(notifications)", // Private enrichment of already authorized notifications.
  "public.record_referral_pack_card_removals()", // Statement trigger only; records one removal per deleted copy.
  "public.queue_deleted_banner_checks()", // Statement trigger only; queues affected banner owners.
  "public.finish_deleted_banner_check()", // Deferred trigger only; rechecks final ownership before clearing a banner.
  "public.publish_blackout_cards()", // Only the cron owner publishes cards in the event window.
  "public.track_black_market_ban()", // Trigger-only permanent ban clock; private Auth history.
  "public.recover_black_market_cards(uuid, uuid)", // Private 14-day recovery shared only by the owner cron worker.
  "public.recover_due_black_market_cards()", // Owner cron only; never callable by players or service role.
  "public.guard_black_market_card()", // Trigger-only custody guard on recovered copies.
  "public.guard_black_market_listing()", // Trigger-only admission to official auctions.
  "public.referral_event_leaderboard(uuid)", // Aggregate event rankings, called only by the existing guarded progression RPC.
  "public.referral_event_candidates(uuid)", // Private eligibility includes Auth dates and existing anti-abuse approval; never exposed to players.
  "public.referral_event_qualified(uuid)", // Private qualification/deadline query; only the protected DTO and worker consume it.
  "public.settle_referral_events()", // Cron owner only; no client or service-role reward attribution.
  "public.queue_card_rarity_announcement()", // Trigger-only catalogue snapshots; never an API entry point.
  "public.dispatch_card_rarity_announcements()", // Operator cron only, private player-server Discord destination.
  "public.create_daily_mystery_auction()", // Existing cron owner alone creates system auctions; no client/service execution.
  "public.build_data_export_without_twitter_reward(uuid, uuid)", // Existing reservation-gated export; only the owning wrapper adds the caller's Twitter visit receipt.
  "public.build_data_export_without_discord_reward(uuid, uuid)", // Existing reservation-gated export builder; only the owning wrapper adds the caller's Discord receipt.
  "public.anticheat_deleted_account_snapshot_trigger()", // Trigger-only identity/transfer snapshot, private 90-day identity retention. Walid approved.
  "public.prevent_anticheat_ledger_mutation()", // Trigger-only append-only ledger fence; no API execution. Walid approved the anti-cheat rights model.
  "public.record_anticheat_event(text, uuid, uuid, uuid, integer, integer, jsonb, timestamp with time zone)", // Internal trigger/backfill recorder; private aggregates only, never an API entry point. Walid approved.
  "public.capture_trade_anticheat_event()", // Trigger-only trade observation; no automatic sanction and no API execution.
  "public.capture_auction_anticheat_event()", // Trigger-only auction settlement observation; no API execution.
  "public.capture_bid_anticheat_event()", // Trigger-only bid observation; no API execution.
  "public.capture_referral_anticheat_event()", // Trigger-only rewarded-referral observation; no API execution.
  "public.capture_registration_anticheat_event()", // Trigger-only registration event; records no address or IP.
  "public.record_anticheat_context_signal(text, uuid, uuid, uuid, integer, text, jsonb)", // Internal network-context recorder; HMAC stays in the short-lived private association table. Walid approved the anti-cheat extension.
  "public.capture_trade_network_anticheat_event()", // Trigger-only shared-network trade signal; observation only, never an automatic sanction.
  "public.anticheat_runtime_flag_enabled(text)", // Private feature-flag reader used only by the quarantine trigger; never exposed through the API.
  "public.capture_trade_quarantine_shadow()", // Trigger-only shadow evaluator; cannot reserve assets, change trade status, or sanction a player.
  "public.expire_anticheat_shadow_quarantines()", // Scheduled private cleanup of observation-only records; never mutates a player asset.
  "public.anticheat_discord_event_allowed(bigint)", // Private routing policy for the Discord outbox; it exposes no event data and is called only by the trigger.
  "public.archive_failed_anticheat_discord_alerts()", // Scheduled private dead-letter archival after the existing bounded dispatch retries.
  "public.guard_quarantined_trade_card()", // Trigger-only fence on reserved inventory.
  "public.guard_quarantined_trade_listing()", // Trigger-only auction admission fence.
  "public.guard_quarantined_trade_kara()", // Trigger-only protection of reserved balances.
  "public.anticheat_trade_needs_review(trade_offers)", // Private trade admission signal.
  "public.anticheat_settle_trade(trade_offers, uuid)", // Shared settlement reached only through locked and authorized callers.
  "public.close_cancelled_trade_quarantine()", // Trigger-only release of holds after offer withdrawal.
  "public.resolve_trade_quarantine(uuid, integer, text, text, uuid)", // Private common resolution with offer and case locks.
  "public.expire_active_trade_quarantines()", // Flag-gated deadline worker.
  "public.reassess_quarantined_trade(trade_offers, anticheat_quarantines)", // Private deadline classification, no asset mutation.
  "public.evaluate_anticheat_network_clusters()", // Private worker over pseudonymized observations.
  "public.trace_anticheat_pack_edges(uuid[], timestamp with time zone)", // Bounded private traversal over exact card instances.
  "public.evaluate_anticheat_farm_evidence()", // Flag-gated, non-punitive evidence worker.
  "public.anticheat_farm_enforcement_plan(uuid)", // Private deterministic policy evaluator.
  "public.apply_anticheat_farm_policy(uuid)", // Private flag-gated account mutation.
  "public.run_anticheat_farm_policy()", // Private bounded enforcement job.
  "public.enqueue_anticheat_operational_alert(text, uuid, uuid)", // Private allowlisted events for the Discord outbox.
  "public.capture_anticheat_operational_alert()", // Trigger-only operational alert projection.
  "public.format_anticheat_discord_alert()", // Trigger-only Discord rendering from private evidence.
  "public.anticheat_pending_farm_rewards(uuid, text)", // Private proof projection for pending referral rewards.
  "public.anticheat_additional_farm_scenarios(uuid[])", // Private independent classifiers.
  "public.attach_anticheat_farm_scenarios(uuid, uuid[], integer)", // Private merge of scenario evidence into the current cohort review.
  "public.with_anticheat_sanction_hold_conflicts(jsonb)", // Private decorator for existing admin-only previews.
  "public.anticheat_evidenced_referral_hold(referrals)", // Private corroborated hold policy used by referral verification.
  "public.anticheat_farm_evidence_version(anticheat_farm_evidence)", // Private deterministic version of the case evidence.
  "public.reopen_anticheat_case_on_new_signal()", // Trigger-only workflow fence: a fresh signal reopens a reviewed case without applying a sanction.
  "public.is_disposable_email(text)", // Indexed public-source signup policy; only the Auth INSERT trigger, never API roles. Walid approved.
  "public.guard_disposable_signup()", // Auth INSERT-only trigger: rejects new disposable addresses without touching existing accounts. Walid approved.
  "public.with_leaderboard_history(jsonb, text)", // Internal enrichment of already-authorized results only; no direct API execution.
  "public.dispatch_notification_push()", // Trigger-only dispatch of committed notification events; no API execution.
  "public.guard_trade_offer_submission()", // Trigger-only transactional anti-spam admission; no API or service-role execution.
  "public.bump_catalogue_links_version()", // Trigger-only: bumps the private catalogue-links cache version on editorial writes; never an API entry point.
  "public.log_collection_score_change()", // Trigger-only: appends changed player ids to the private score log; players may write their own user_cards (RLS), never an API entry point.
  "public.log_license_score_change()", // Trigger-only: appends changed player ids to the private license score log; players may write their own user_cards (RLS), never an API entry point.
  "public.leaderboard_collection_without_styles(integer, integer, text, boolean)", // Internal score/visibility projection; only the public entitlement-aware leaderboard wrapper can execute it.
  "public.leaderboard_referrals_without_styles(integer, integer, text, boolean)", // Internal referral projection; no direct API access, cosmetics appended only after the wrapper's authorized page is known.
  "public.collection_ranked_copies(uuid, text, text[], text[], boolean, text, boolean, boolean, text)", // Internal filtered/ranked copies of one player; only the own-collection page, counts and copies wrappers (auth.uid()).
  "public.guard_gif_rating()", // Trigger-only GIF rating fence on player writes (#379); no API entry point.
  "public.guard_wall_media_cleanup()", // Trigger-only binding/upload cleanup fence; no API entry point.
  "public.lock_friend_request_pair(uuid, uuid)", // Internal account-deletion shared fences before the existing social pair lock; never an API entry point.
  "public.dismiss_friend_request_notification()", // Trigger-only removal of the exact resolved request notification; no API access.
  "public.wall_reply_author_visible(uuid)", // Internal reply-only actor guard: active account and bilateral blocks, never profile-wall privacy; parent ACL checked by callers.
  "public.wall_post_interaction_allowed(uuid, uuid)", // Internal common post ACL for read/mutation/report/media/notification wrappers; no API execution.
  "public.delete_wall_content_core(text, uuid)", // Shared deletion/cascade mechanics; only owner-checked player and admin-only report wrappers.
  "public.build_data_export_without_binders(uuid, uuid)", // Existing export body: callable only by the owning reservation-gated wrapper.
  "public.build_data_export_without_referrals(uuid, uuid)", // New internal snapshot helper: only the owning export wrapper, never service_role or players.
  "public.guard_wall_media_binding()",
  "public.build_data_export_without_reply_media(uuid, uuid)",
  "public.notify_wall_post_reply()",
  "public.notify_wall_mentions()", // Wall write trigger; checks recipient access before emitting notification.
  "public.send_private_message_content(uuid, text, uuid, text, bytea)", // Shared authorization, rate limits and insert path for private messages.
  "public.cleanup_wall_reply_notifications()",
  "public.prepare_account_deletion_without_billing(uuid)",
  "public.build_data_export_without_wall_interactions(uuid, uuid)",
  "public.wall_actor_visible(uuid)",
  "public.wall_interaction_owner(uuid)",
  "public.cleanup_wall_interactions()",
  "public.get_wall_post_activity_without_reactions(uuid, timestamp with time zone, uuid)",
  "public.build_data_export_without_reactions(uuid, uuid)",
  "public.cleanup_wall_reactions()",
  "public.set_card_custom_image(uuid, text)" // Closed 2026-11-06: custom art is saved by the server route only (weight check); kept for older migrations. PhyesGG approved.
]; // Internal helpers: owning SECURITY DEFINER wrappers/triggers only, never service_role or players.

export const serverOnly = {
  "public.pack_verification_step(uuid, uuid, text, text, uuid)": [
    "service_role"
  ], // Pack route only. Session-bound nonce and Siteverify approval, never callable by players.
  "public.validate_discord_commerce(uuid, text)": ["service_role"], // Verified OAuth callback only. No rewards or client-supplied identity.
  "public.claim_discord_reward(uuid, text)": ["service_role"], // Server-verified Discord membership only; atomic fixed five-pack credit, permanent unique receipts per player and Discord identity. No player execution.
  "public.set_card_custom_image_for_player(uuid, uuid, text)": ["service_role"], // /api/collection/custom-image only: verified session player, 8 MB weight check, same host/ownership/Pro/ban rules. PhyesGG approved.
  "public.pending_self_deletion(uuid)": ["service_role"], // Operator checks one interrupted self-request without direct access to private evidence.
  "public.begin_self_requested_account_deletion(uuid)": ["service_role"], // Server-only provenance after recent authentication and explicit self-deletion confirmation; same deletion fence, no browser access. Walid approved.
  "public.record_anticheat_network_observation(uuid, text)": ["service_role"], // Trusted same-origin route only; verified session plus Cloudflare-produced versioned HMAC, never a raw IP. Walid approved.
  "public.record_anticheat_device_observation(uuid, text)": ["service_role"], // Trusted same-origin route only; verified session plus a seven-day first-party random token hash. Walid approved.
  "public.record_anticheat_trade_connection(uuid, text, text)": [
    "service_role"
  ], // Latest pair comes from the verified session and one trusted request.
  "public.get_push_notification(uuid, timestamp with time zone)": [
    "service_role"
  ], // Exact notification/version, same live ACL as the in-app reader, trusted push route only.
  "public.record_giphy_gif_rating(text, text)": ["service_role"], // Trusted GIF verification route only: records the rating GIPHY returned for a validated id; no browser access.
  "public.get_orphan_wall_media(text, boolean)": ["service_role"] // Operator inventory/claim only, 24h grace, exact-object fences; no browser access.
};

const allowlist = {
  "public.get_active_market_request_count()": ["authenticated"], // Caller’s active orders across all binders.
  "public.market_request_quotes(jsonb)": ["authenticated"], // Visible competition and availability for the caller's drafts.
  "public.set_market_request_notifications(boolean, boolean, integer, jsonb)": [
    "authenticated"
  ], // Own alert criteria only.
  "public.market_request_card_status(uuid, text, boolean, boolean)": [
    "authenticated"
  ], // One edition, own request and best accessible offer. No seller identities.
  "public.browse_market_requests(jsonb, text, boolean, boolean, uuid, integer, integer, boolean, boolean, text, text, text, uuid)":
    ["authenticated"], // Grouped public offers or own filtered history. Copies and notices are caller scoped.
  "public.manage_market_requests(text, jsonb)": ["authenticated"], // Caller-owned, price-checked edits, cancellations and renewals.
  "public.sell_request_copies(jsonb, boolean)": ["authenticated"], // Verified copies, prices and duplicate counts, settled through the existing sale routine.
  "public.market_card_sales(uuid, text, boolean, boolean)": ["authenticated"], // Only completed public sales for an exact edition, no player identifiers.
  "public.set_market_request_notifications(boolean, boolean, integer)": [
    "authenticated"
  ], // Own alert thresholds and duplicate preference only.
  "public.create_market_requests(jsonb)": ["authenticated"], // Atomic own-request reservations using the single-request guards.
  "public.create_market_request(uuid, integer, uuid, boolean, boolean, text)": [
    "authenticated"
  ], // Own prepaid exact-card order only.
  "public.cancel_market_request(uuid)": ["authenticated"], // Own request, one transactional refund.
  "public.fill_market_request(uuid, uuid)": ["authenticated"], // Atomic exact-copy settlement, all ownership and eligibility rechecked.
  "public.get_market_request_receipt(uuid)": ["authenticated"], // Read-only receipt; the function verifies that the caller is the buyer or seller.
  "public.get_market_counts()": ["authenticated"], // Global public-market totals only; no player balances or identities.
  "public.get_collection_cover_assets(uuid, text[])": ["authenticated"], // Combined bounded Pro-gated media and frames for visible folders.
  "public.get_notification_badge()": ["authenticated"], // Current player's visible unread count, inventory changes and immediate refunds only.
  "public.get_requestable_binder_cards_page(text, boolean, text, text, text, integer, integer, text)":
    ["authenticated"], // Own binder completion and missing cards with an eligible seller. No seller identities.
  "public.get_market_request_binder_cards_page(text, boolean, text, text, text, boolean, integer, integer)":
    ["authenticated"], // Public binder membership and the caller's own missing-card filter only.
  "public.browse_market_requests(text, boolean, boolean, uuid, integer, integer, boolean, boolean, text, text, text, uuid)":
    ["authenticated"], // Active public requests and own history; only caller's eligible copies.
  "public.set_market_request_notifications(boolean)": ["authenticated"], // Own sale alert preference only.
  "public.admin_configure_black_market(boolean)": ["authenticated"], // Admin-only event and automatic recovery switch.
  "public.admin_schedule_black_market_edition(date, uuid[])": ["authenticated"], // Admin-only scheduling of recovered copies with fixed edition terms.
  "public.admin_schedule_black_market_edition(date, uuid[], integer[])": [
    "authenticated"
  ], // Admin-only scheduling with a validated starting price for each lot.
  "public.admin_get_black_market_stock()": ["authenticated"], // Admin-only bounded recovered inventory.
  "public.admin_set_black_market_idle_status(text)": ["authenticated"], // Admin-only between-editions status.
  "public.admin_get_black_market_recovery_queue(integer, uuid)": [
    "authenticated"
  ], // Admin-only pending cards and their recovery blockers.
  "public.get_gta_sunset_event()": ["authenticated"], // Public event and only the current player’s opening.
  "public.get_card_cosmetic_shop()": ["authenticated"], // Offers and only the caller's purchases and balance.
  "public.buy_card_cosmetic(text, integer, integer, uuid)": ["authenticated"], // Price-checked and retry-safe purchase for the caller.
  "public.get_my_card_cosmetics()": ["authenticated"], // Own purchases and owned card loadouts only.
  "public.set_card_cosmetic(uuid, text, text)": ["authenticated"], // Equips an owned cosmetic on an owned card.
  "public.set_my_invocation_card_back(text)": ["authenticated"], // Selects a card back owned by the caller.
  "public.get_blackout_event()": ["authenticated"], // Scheduled event and current player wallet only.
  "public.buy_blackout_packs(integer, uuid)": ["authenticated"], // Purchases against the caller’s wallet during the event.
  "public.open_blackout_booster(uuid)": ["authenticated"], // Consumes only the caller’s credit and writes their own collection.
  "public.get_christmas_event()": ["authenticated"], // Event dates and the caller's reserve and calendar.
  "public.christmas_event_action(text, integer, uuid)": ["authenticated"], // Applies a validated purchase, donation or claim to the caller.
  "public.get_christmas_tree()": ["authenticated"], // Community progress and the caller's rewards.
  "public.get_christmas_tree_chat()": ["authenticated"], // Event chat read with participation and moderation checks.
  "public.send_christmas_tree_message(text, uuid, text)": ["authenticated"], // Posts only as the caller after participation and moderation checks.
  "public.open_christmas_booster(uuid)": ["authenticated"], // Consumes a booster belonging to the caller.
  "public.open_gold_pack()": ["authenticated"], // Consumes the caller's Gold Pack reward.
  "public.open_tree_ssr_pack(integer)": ["authenticated"], // Consumes the caller's matching sapin milestone.
  "public.sync_christmas_tree_rewards(integer)": ["authenticated"], // Credits and acknowledges the caller's earned rewards.
  "public.get_christmas_tree_shop_gift_offers()": ["authenticated"], // Lists items eligible for the caller's earned shop gift.
  "public.claim_christmas_tree_shop_gift(text)": ["authenticated"], // Credits one selected item to the eligible caller.
  "public.christmas_tree_milestone_notices(integer[])": ["authenticated"], // Reads and acknowledges the caller's reached milestones.
  "public.get_black_market_timing()": ["authenticated"], // Public deadlines without lots.
  "public.restore_black_market_deal(uuid[])": ["authenticated"], // Eligible copies owned by the caller only.
  "public.get_black_market_event()": ["authenticated"], // Authenticated public event DTO; no source identities or recovery records.
  "public.get_my_black_market_sacrifices(integer)": ["authenticated"], // Only the caller's own receipts.
  "public.list_black_market_sacrifices(text, text, integer, text, text, text, boolean)":
    ["authenticated"], // Own eligible copies during a live edition.
  "public.sacrifice_black_market_cards(uuid[], boolean)": ["authenticated"], // Exactly three locked and revalidated copies of a single rarity.
  "public.get_black_market_history(date)": ["authenticated"], // Settled totals and public record sales only.
  "public.get_black_market_activity()": ["authenticated"], // Public final sale prices and winner profile visuals, plus own wins and pending reminders.
  "public.set_black_market_reminder(uuid, boolean)": ["authenticated"], // Changes only the current user's reminders for scheduled cards.
  "public.get_referral_event()": ["authenticated"], // Own progression and pending pseudos only; read-only, cannot award tiers.
  "public.update_catalogue_card_announced(uuid, jsonb, uuid)": [
    "authenticated"
  ], // Admin-only name/category import update with the same existing-card field whitelist and grouped announcement.
  "public.get_catalogue_import_summary(uuid)": ["anon", "authenticated"], // Public catalogue licence/count summary of a completed announcement only; no source CSV, author, private config or player data.
  "public.import_catalogue_cards_announced(jsonb, uuid, boolean)": [
    "authenticated"
  ], // Existing catalogue import restricted to admins or trusted operators; protected AniList imports remain service-only.
  "public.finish_catalogue_discord_import(uuid)": ["authenticated"], // Admin/operator-only finalisation of catalogue announcements, no webhook access or player data.
  "public.claim_catalogue_achievement(text)": ["authenticated"], // Own completed extended tier; delegates legacy claims without changing their locks.
  "public.get_achievement_catalogue()": ["authenticated"], // New own catalogue reader; the legacy eleven-achievement reader remains unchanged.
  "public.list_notifications(integer, boolean)": ["authenticated"], // Evaluates and reads only the caller's progress and notifications.
  "public.mark_progress_notifications_read()": ["authenticated"], // Clears only the caller's mission and achievement notifications.
  "public.admin_create_karas_gift_code(integer, text, boolean)": [
    "authenticated"
  ], // Admin authorization, server-generated gift code with an admin-selected usage mode.
  "public.redeem_karas_gift_code(text)": ["authenticated"], // Own balance, one-time credit under the gift row lock.
  "public.admin_get_karas_gift_history(integer, uuid)": ["authenticated"], // Admin-only masked issuance and recipient history.
  "public.get_missions()": ["authenticated"], // Own fixed missions; settles only the caller's earned historical milestones.
  "public.claim_mission_milestone(text, timestamp with time zone, integer)": [
    "authenticated"
  ], // Own validated milestone; server amount and unique claim ledger.
  "public.claim_achievement_upgrade(text)": ["authenticated"], // Own seeded migration bonus; one player-initiated claim.
  "public.record_friend_visit(text)": ["authenticated"], // Counts only the caller's visit to an accepted friend, once per day.

  "public.claim_twitter_visit_reward()": ["authenticated"], // User-authorized one-time visit gift for auth.uid(), fixed five packs, ban/deletion/email guards; no follow verification claimed. Approved by the owner.
  "public.get_discord_reward_status()": ["authenticated"], // Own gift/prompt booleans only, no caller-supplied identity or Discord id.
  "public.dismiss_discord_reward_prompt()": ["authenticated"], // Permanently dismisses only auth.uid()'s home invitation after ban/deletion guards; grants no reward.
  "public.set_collection_cover(text, text)": ["authenticated"], // Walid approved: own target and paid Pro; HTTPS Imgur/Pinterest links or validated own media; reset allowed after expiry.
  "public.set_collection_cover_framed(text, text, jsonb)": ["authenticated"], // Walid approved: same owner- and Pro-gated cover writer; framing metadata is validated server-side with the media update.
  "public.get_collection_covers(uuid, text[])": ["authenticated"], // Walid approved: bounded cosmetic read, collection privacy and featured-folder visibility.
  "public.get_collection_cover_frames(uuid, text[])": ["authenticated"], // Walid approved: bounded frame read for the same visible collections; Pro-gated owner media only.
  "public.get_profile_featured_items(uuid)": ["authenticated"], // Walid approved: unified read with collection privacy and no private folder data.
  "public.set_profile_featured_selection(text[], uuid[], text[])": [
    "authenticated"
  ], // Mixed order, active owner only, bounded selection, own folders, atomic update, collection favorites unchanged.
  "public.save_license_folder(uuid, text, text, uuid[], boolean)": [
    "authenticated"
  ], // Walid approved: active owner only, validated catalogue membership, bounded cards/folders.
  "public.delete_license_folder(uuid)": ["authenticated"], // Walid approved: active owner only; no asset deletion.
  "public.get_license_folders(uuid, text, boolean)": ["authenticated"], // Walid approved: bounded listing, collection privacy and featured-only for visitors.
  "public.get_license_folder_cards(uuid, text, boolean, integer, integer)": [
    "authenticated"
  ], // Walid approved: bounded catalogue reader, owner or featured folder, collection privacy.
  "public.admin_list_anticheat_related_accounts(uuid, text, text, integer, integer)":
    ["authenticated"], // Bounded, read-only admin overview of existing/deleted economic and recent connection links; identities expire after 90 days. Walid approved.
  "public.admin_list_anticheat_quarantines(text, integer, integer)": [
    "authenticated"
  ], // Admin-only bounded quarantine queue; it returns conclusions, never network or browser pseudonyms.
  "public.admin_resolve_trade_quarantine(uuid, integer, text, text)": [
    "authenticated"
  ], // Admin guard, versioned decision and mandatory reason.
  "public.respond_trade_offer_with_status(uuid, text)": ["authenticated"], // Same recipient and ban guards as the existing response RPC.
  "public.admin_list_anticheat_clusters(uuid)": ["authenticated"], // Admin-only bounded cluster and member summaries without technical identifiers.
  "public.admin_preview_anticheat_farm_recovery(uuid)": ["authenticated"], // Admin-only plan for attributed assets and protected holdings.
  "public.admin_anticheat_workload()": ["authenticated"], // Admin-only workload and database counters.
  "public.admin_simulate_anticheat_farm(uuid)": ["authenticated"], // Admin-only dry run without account mutations.
  "public.admin_restore_anticheat_restriction(uuid, text)": ["authenticated"], // Admin, accepted appeal and exact restriction match.
  "public.admin_compensate_anticheat_recovery(uuid, text, uuid, text)": [
    "authenticated"
  ], // Exact matching receipt, approved appeal and enabled compensation.
  "public.admin_record_anticheat_recovery_failure(uuid, text)": [
    "authenticated"
  ], // Admin-only sanitized failure accounting.
  "public.admin_issue_anticheat_appeal_token(uuid, text)": ["authenticated"], // Admin-only after documented identity verification.
  "public.consume_anticheat_appeal_token(text, text)": [
    "anon",
    "authenticated"
  ], // Scoped single-use 15-minute capability; no public receipt lookup.
  "public.admin_preview_anticheat_asset_recovery(uuid, text, uuid)": [
    "authenticated"
  ], // Read-only exact attribution and availability.
  "public.admin_apply_anticheat_asset_recovery(uuid, text, uuid, text, text)": [
    "authenticated"
  ], // Flag, admin, current proof and locked exact asset.
  "public.admin_cancel_anticheat_pending_reward(uuid, text, uuid, text)": [
    "authenticated"
  ], // Reviewed individual proof and locked, unpaid referral.
  "public.admin_recover_anticheat_unused_reward_lot(uuid, text, uuid, integer, text)":
    ["authenticated"], // Admin-only reviewed and reconciled single-lot recovery.
  "public.get_my_anticheat_sanction_history()": ["authenticated"], // Own published receipts and own appeal outcome only.
  "public.submit_my_anticheat_appeal(text, uuid, text)": ["authenticated"], // Owned receipt, one append-only appeal.
  "public.admin_list_anticheat_appeals()": ["authenticated"], // Admin-only bounded appeal inbox.
  "public.admin_review_anticheat_appeal(uuid, text, text)": ["authenticated"], // Admin-only one terminal review per appeal.
  "public.admin_void_anticheat_warning(uuid, text)": ["authenticated"], // Admin-only correction of a zero-asset warning after review.
  "public.admin_send_player_warning(uuid, uuid, text)": ["authenticated"], // Administrators alone can issue manual warnings.
  "public.admin_get_player_moderation_history(uuid, integer)": [
    "authenticated"
  ], // Admin-checked, per-player warning and sanction summaries.
  "public.acknowledge_player_warning(uuid)": ["authenticated"], // Only the recipient can acknowledge their own warning.
  "public.admin_review_anticheat_farm(uuid, text, text, text)": [
    "authenticated"
  ], // Admin-only append-only review; applies no sanctions.
  "public.admin_get_referral_pack_provenance(uuid[])": ["authenticated"], // Admin-only bounded source and transfer trail for referral-funded pack cards. Walid approved.
  "public.get_pack_favorite_card_ids(uuid[], boolean)": ["authenticated"], // Own favorite membership only, active session, at most 500 catalogue IDs, no mutation. Walid approved.
  "public.admin_list_deleted_accounts(text, uuid, boolean, integer, integer)": [
    "authenticated"
  ], // Admin-only bounded deleted identity history; PII hidden after 90 days. Walid approved.
  "public.admin_preview_deleted_account_sanction(uuid, uuid[])": [
    "authenticated"
  ], // Admin-only exact preview across selected deleted sources, including accepted trades and sold auctions. Walid approved.
  "public.admin_apply_deleted_account_sanction(uuid, uuid[], text, uuid, text)":
    ["authenticated"], // Admin-only note, confirmation, unchanged preview and globally single-use recovery. Walid approved.
  "public.admin_list_anticheat_connections(uuid[])": ["authenticated"], // Admin-only bounded pair context, no IP/HMAC/browser token returned. Walid approved.
  "public.admin_preview_sanction(uuid, text, uuid, uuid[])": ["authenticated"], // Explicit manual admin review; network context is informational. Walid approved.
  "public.admin_apply_sanction(uuid, text, uuid, uuid[], text, text, uuid, text)":
    ["authenticated"], // Explicit admin confirmation, note and unchanged preview; transactional unlock/cancellation/refunds, immutable recovery. Walid approved.
  "public.admin_preview_deleted_smurf_recovery(uuid, uuid[])": [
    "authenticated"
  ], // Admin-only bounded historical preview; deleted sources remain anonymous. Walid approved.
  "public.admin_apply_deleted_smurf_recovery(uuid, uuid[], text, text, uuid)": [
    "authenticated"
  ], // Admin-only historical recovery with independent evidence, exact assets, immutable claims and explicit primary confirmation. Walid approved.
  "public.admin_list_smurf_sanction_candidates(uuid)": ["authenticated"], // Admin predicate; bounded accepted-trade counterparties and boolean context only. Walid approved.
  "public.admin_preview_smurf_sanction(uuid, uuid)": ["authenticated"], // Admin predicate; exact pair, traceable asset preview, no mutation. Walid approved.
  "public.admin_apply_smurf_sanction(uuid, uuid, text, uuid)": [
    "authenticated"
  ], // Admin predicate; explicit pair confirmation, atomic ban/recovery and immutable audit. Walid approved.
  "public.get_my_pending_sanctions()": ["authenticated"], // Own committed/published pending receipts only; no private evidence. Walid approved.
  "public.acknowledge_my_sanction(uuid)": ["authenticated"], // Own receipt only, server timestamp only; no sanction edits. Walid approved.
  "public.get_ranking_license_choices(text, text, text, boolean, integer, integer)":
    ["authenticated"], // A-Z catalogue metadata only; auth and ban guards. Walid approved.
  "public.get_profile_likes_leaderboard(integer, integer, text, boolean)": [
    "authenticated"
  ], // Public active profiles, bilateral blocks, aggregate counts only; own private count. Walid approved this addition.
  "public.get_license_leaderboard(text, integer, integer, text, boolean)": [
    "authenticated"
  ], // Same visibility fence, distinct current cards for one exact binder, bounded pages; no private holdings. Walid approved this addition.
  "public.binder_popularity_counts(text)": ["authenticated"], // Authenticated aggregate of distinct effective favorites per binder; no player identity or individual preference rows. Walid approved this addition.
  "public.get_my_locale()": ["authenticated"], // Only the JWT owner's nullable locale; no target identifier.
  "public.set_my_locale(text)": ["authenticated"], // Validated en/fr/NULL update on auth.uid() only.
  "public.assert_player_not_banned()": ["authenticated"], // Reads only the caller's own auth.users ban state; raises ACCOUNT_BANNED. Needed by SECURITY INVOKER wrappers and Storage policies.
  "public.authorize_wall_reply_media_cleanup(text)": ["authenticated"], // Only own moderator receipt for an exact unbound storage object; trusted server cleanup, no broad storage read/delete grant.

  "public.get_public_wall_feed(timestamp with time zone, uuid, integer)": [
    "authenticated"
  ], // Bounded live public-wall projection; requires active viewer and enforces privacy, deletion and bilateral blocks.
  "public.cancel_friend_request(uuid)": ["authenticated"], // Caller can delete only their own pending outgoing request, under the existing social pair lock.
  "public.get_wall_reply_reaction_players(uuid, uuid, text, uuid)": [
    "authenticated"
  ], // Live post, reply and player visibility, paged.
  "public.set_wall_reply_reaction(uuid, uuid, text, boolean)": [
    "authenticated"
  ], // Caller only, authorized reply, bounded and idempotent.
  "public.get_wall_reaction_players(uuid, text, uuid)": ["authenticated"], // Visible reactors only, after the post access check.
  "public.get_social_reply(uuid)": ["authenticated"], // Recipient-only post and reply with live wall and actor checks.
  "public.get_wall_posts_activity(uuid[])": ["authenticated"], // Maximum 20 posts; delegates each ACL and activity projection to the existing unit reader, omitting unavailable posts.

  "public.admin_delete_reported_wall_content(uuid)": ["authenticated"], // Admin predicate, existing wall report only, atomic audit; private cleanup paths for trusted server Storage removal and retry.
  "public.admin_moderate_reported_content(uuid)": ["authenticated"], // Admin predicate, reported DM or wall item by its reported author only; hides content, atomic audit; private cleanup paths for trusted server Storage removal.
  "public.admin_get_reported_wall_media(uuid)": ["authenticated"], // Admin predicate, read-only current media path of a reported wall item for the private admin preview route.
  "public.get_visible_card_prestige(uuid[], uuid[])": ["authenticated"], // Caller catalogue or viewable instances only.
  "public.set_master_card(text, uuid)": ["authenticated"], // One owned card per caller and Master binder.
  "public.get_binder_stage_leaderboard(text, integer, integer, integer)": [
    "authenticated"
  ], // Public profiles and the caller, one binder and stage per page.
  "public.advance_binder_prestige(text, integer, uuid)": ["authenticated"], // Caller-only sequential cosmetic unlocks.
  "public.get_binder_albums_page(uuid, text, text, boolean, integer, integer)":
    ["authenticated"], // Exact caller/friend can_view_collection ACL; no anonymous ownership or preference access.
  "public.get_binder_albums_page(uuid, text, text, boolean, integer, integer, boolean)":
    ["authenticated"], // Same collection visibility, with optional filtering to complete binders before pagination.
  "public.get_binder_cards_page(uuid, text, text, text, text, boolean, integer, integer)":
    ["authenticated"], // Same owner/friend ACL, exact stable key, bounded page; source metadata unchanged.
  "public.get_binder_cards_page(uuid, text, text, text, text, boolean, integer, integer, text)":
    ["authenticated"], // Same collection visibility, stable key and page cap; adds an allowlisted sort before pagination.
  "public.set_binder_favorite(text, boolean)": ["authenticated"], // Only auth.uid()'s preference, live catalogue key, account access check.
  "public.add_binder_to_wishlist(text)": ["authenticated"], // auth.uid()'s own wishlist only; unowned cards of one binder key or license, idempotent insert.
  "public.resolve_binder_favorite(text, text[])": ["authenticated"], // Own existing legacy favorite and only its actual candidate keys; raw preference retained.
  "public.get_card_binder_metadata(uuid[])": ["anon", "authenticated"], // Public catalogue labels only, maximum 500 card IDs; never proofs or player data.
  "public.get_binder_completion_titles()": ["authenticated"], // Public licence names and categories only, no player or inventory data.
  "public.get_binder_catalogue_totals()": ["anon", "authenticated"], // Public catalogue counts, no player/ownership data.
  "public.get_binder_catalogue_page(text, text, text, integer, integer, text)":
    ["anon", "authenticated"], // Existing public catalogue scope, bounded search and source-preserving rows.
  "public.get_profile_binders_page(text, text, integer, integer)": [
    "authenticated"
  ], // Bounded public catalogue choices for own widget editor, no preferences.
  "public.set_profile_binder_widgets(jsonb)": ["authenticated"], // Own profile only, bounded category/key validation; historical widgets retained.
  "public.get_profile_details_with_binders(text)": ["authenticated"], // Delegates existing profile/block/ban ACL and canViewCollection before favorite progress.
  "public.evolve_lr_card(uuid[])": ["authenticated"], // Three owned identical LR copies of the same variant only; stable row locks, evolved/locked/auction exclusions and atomic replacement.
  "public.publish_wall_post_reply_media(uuid, uuid, text, text, text)": [
    "authenticated"
  ], // Same friend/self wall ACL, bounded own reply and rate limits; one validated own private upload or allowlisted GIF. Walid review required.
  "public.get_wall_reply_media(uuid)": ["authenticated"], // Narrow attachment path only after parent post and reply author live ACL; no table SELECT or service bypass.
  "public.wall_reply_media_access(text, boolean)": ["authenticated"], // Storage policy predicate: same parent/author ACL for reads, only caller-owned unreferenced reply uploads for deletion.
  "public.get_home_wall_feed(timestamp with time zone, uuid, integer)": [
    "authenticated"
  ], // Home timeline: auth.uid()'s own wall plus accepted friends, same live wall ACL, bans/deletion fences and bounded cursor. Walid review required.
  "public.set_wall_post_reaction(uuid, text, boolean)": ["authenticated"], // Allowed emoji only, own desired state, live friend/self post ACL, serialized maximum 8 reactions per post. Walid review required.
  "public.get_wall_post_activity(uuid, timestamp with time zone, uuid)": [
    "authenticated"
  ], // Accepted friend/self post; live wall ACL and filtered reply authors, bounded page. Walid review required.
  "public.set_wall_post_like(uuid, boolean)": ["authenticated"], // Idempotent desired state for auth.uid() only; same post ACL.
  "public.publish_wall_post_reply_to(uuid, uuid, uuid, text, text, text)": [
    "authenticated"
  ], // Active caller, same visible parent post/comment, own media, bounded rate and idempotent UUID. Walid approved.
  "public.publish_wall_post_reply(uuid, uuid, text)": ["authenticated"], // Own bounded text reply, idempotent UUID, serialized rate limit, same post ACL.
  "public.find_wall_mention_players(text[], boolean)": ["authenticated"], // Bounded pseudonym search and resolution, active accounts and bilateral blocks.
  "public.delete_wall_post_reply(uuid, uuid)": ["authenticated"], // Only auth.uid()'s own reply on an accessible post.
  "public.get_friend_wall_feed(timestamp with time zone, uuid, integer)": [
    "authenticated"
  ], // Bounded accepted-friend wall feed for auth.uid(); existing wall ACL, bilateral blocks, bans and deletion fences. Requires Walid ACL review before production.
  "public.get_recent_big_pulls(integer)": ["authenticated"], // Bounded public pulls; private identity/appearance are null, blocked/banned/deleted players excluded.
  "public.browse_auctions_page(integer, text, text, text, text, text)": [
    "authenticated"
  ], // Bounded market prefixes, same viewer visibility as list_auctions_page; no anonymous access. Requires Walid ACL review.
  "public.admin_get_player(uuid)": ["authenticated"], // Admin-only account and inventory projection.
  "public.admin_get_ops_monitor(integer)": ["authenticated"], // Admin-only read of host monitor snapshots (infrastructure metrics, no account data). PhyesGG approved.
  "public.admin_list_anticheat_cases(text, text, integer, integer)": [
    "authenticated"
  ], // Admin predicate; aggregate explainable risk cases only, private tables remain inaccessible. Walid approved.
  "public.admin_list_anticheat_events(uuid, text, integer, integer)": [
    "authenticated"
  ], // Admin predicate; bounded private event DTO without direct ledger access. Walid approved.
  "public.admin_review_anticheat_case(uuid, text, text)": ["authenticated"], // Admin predicate; immutable bounded review note and case workflow only. Walid approved.
  "public.admin_list_players(text, integer, integer)": ["authenticated"], // Admin-only paginated account search.
  "public.admin_remove_player_card(uuid)": ["authenticated"], // Admin-only removal of one owned copy, including safe auction cancellation.
  "public.admin_set_user_ban(uuid, boolean)": ["authenticated"], // Admin-only moderation action with self/admin protection.
  "public.admin_search_reports(text, text, integer, integer)": [
    "authenticated"
  ], // Admin-only enriched report dashboard.
  "public.admin_search_card_reports(text, text, integer, integer)": [
    "authenticated"
  ], // Admin-only catalogue report dashboard.
  "public.admin_card_reference_counts(uuid)": ["authenticated"], // Admin RPC checks administrator status before reading references.
  "public.admin_delete_card(uuid)": ["authenticated"], // Admin-only atomic catalogue deletion cleans owned copies and related activity.
  "public.admin_delete_cards(uuid[])": ["authenticated"], // Admin-only atomic bulk deletion; same internal helper as admin_delete_card.
  "public.admin_preview_delete_cards(uuid[])": ["authenticated"], // Admin-only read-only impact preview before bulk deletion.
  "public.admin_list_reports(text, integer, integer)": ["authenticated"], // Moderation RPC checks administrator status.
  "public.admin_set_report_status(uuid, text)": ["authenticated"], // Moderation update checks administrator status.
  "public.admin_set_card_report_status(uuid, text)": ["authenticated"], // Card moderation update checks administrator status.
  "public.block_user(uuid)": ["authenticated"], // Player can block users for their own account.
  "public.cancel_auction(uuid)": ["authenticated"], // Seller can cancel their own eligible auction.
  "public.cancel_trade_offer(uuid)": ["authenticated"], // Participant can cancel their own eligible trade.
  "public.claim_achievement(text)": ["authenticated"], // Player claims their own completed achievement reward.
  "public.create_auction(uuid, integer, integer)": ["authenticated"], // Player lists an owned eligible card.
  "public.create_card_share(uuid, boolean)": ["authenticated"], // Player shares their own card.
  "public.create_folder(text)": ["authenticated"], // Player creates their own collection folder.
  "public.create_referral_code()": ["authenticated"], // Creates or returns only auth.uid()'s opaque referral code.
  "public.create_trade_offer(uuid, uuid[], integer, uuid[], integer, uuid)": [
    "authenticated"
  ], // Player proposes a validated trade with owned assets.
  "public.delete_card_share(text)": ["authenticated"], // Owner revokes their card share.
  "public.delete_folder(uuid)": ["authenticated"], // Owner removes their folder.
  "public.discard_collection_card(uuid)": ["authenticated"], // Player discards their own eligible card.
  "public.discard_collection_cards(uuid[])": ["authenticated"], // Player atomically discards one validated batch of their own cards.
  "public.discard_decision_pack()": ["authenticated"], // Player atomically sells every remaining choice in their own pending Decision Pack.
  "public.discard_decision_pack_card(uuid)": ["authenticated"], // Player discards their own decision pack choice.
  "public.discard_regular_pack_card(uuid)": ["authenticated"], // Player discards their own regular pack card.
  "public.evolve_ssr_card(uuid[])": ["authenticated"], // Player evolves validated owned copies.
  "public.get_achievements()": ["authenticated"], // Reads the current player's achievement progress.
  "public.get_auction(uuid)": ["authenticated"], // Marketplace detail with viewer access checks.
  "public.get_mystery_special_editions(uuid[], boolean)": ["authenticated"], // Public dates and counts for requested copies only.
  "public.get_mystery_certificate(uuid)": ["authenticated"], // Public provenance of one surviving copy. No player IDs.
  "public.my_pending_mystery_choices()": ["authenticated"], // Only the caller's outstanding awards.
  "public.finish_mystery_v2(uuid)": ["authenticated"], // Viewers can request a due V2 reveal. The database checks the locked deadline.
  "public.choose_mystery_card(uuid, integer)": ["authenticated"], // Only the winner can keep one of the two frozen options.
  "public.get_mystery_auction_event()": ["authenticated"], // Public event timing and the same authenticated auction detail; no write path.
  "public.list_mystery_auction_history_page(timestamp with time zone)": [
    "authenticated"
  ], // Same revealed-only feed and ban fence; edition cursor includes both daily slots.
  "public.list_mystery_auction_history(date)": ["authenticated"], // Bounded, read-only revealed snapshots; active cards excluded.
  "public.get_auction_chat(uuid)": ["authenticated"], // Auction chat read checks viewer eligibility.
  "public.get_card_discovery(uuid, integer, integer, boolean)": [
    "authenticated"
  ], // Discovery exposes permitted collector information for exactly one card variant.
  "public.get_shiny_catalogue_page(text, text, text, integer, integer)": [
    "authenticated"
  ], // Catalogue fields only, no copy or player identifiers.
  "public.get_first_lr_copy_badges(uuid[])": ["authenticated"], // Public #1 distinction for requested LR instance IDs only.
  "public.daily_login_bonus(text, date, text)": ["authenticated"], // Caller-only visit, atomic daily claim and equipping owned login titles.
  "public.get_decision_pack_status()": ["authenticated"], // Reads the current player's pack state.
  "public.get_friend_collection_page(uuid, jsonb, integer, integer)": [
    "authenticated"
  ], // Recheck collection visibility for every page.
  "public.get_friend_collection_copies(uuid, uuid[], text)": ["authenticated"], // Same viewer and owner check on detail reads.
  "public.get_friend_collection(uuid)": ["authenticated"], // Collection read enforces friendship and privacy.
  "public.get_friend_panini_album_cards_page(uuid, text, text, text, boolean, integer, integer)":
    ["authenticated"], // Panini card progress enforces the same collection privacy before reading another player.
  "public.get_friend_panini_album_cards_page(uuid, text, text, text, boolean, integer, integer, text)":
    ["authenticated"], // Rarity-filtered pages retain collection privacy and expose only the requested owner's progress.
  "public.get_friend_panini_albums_page(uuid, text, text, integer, integer)": [
    "authenticated"
  ], // Panini album progress enforces the same collection privacy before reading another player.
  "public.get_friendships()": ["authenticated"], // Reads the current player's social relationships.
  "public.get_friendships_page(jsonb, integer)": ["authenticated"], // Bounded pages only expose auth.uid() relationships, preserving the existing privacy and ordering.
  "public.get_game_info()": ["authenticated"], // Narrow access to the current player's balance and game state.
  "public.get_my_active_auction_cards()": ["authenticated"], // Reads the current player's auctioned cards.
  "public.get_pack_destruction_values(uuid[])": ["authenticated"], // Estimates rewards for the player's eligible cards.
  "public.get_profile(text)": ["authenticated"], // Profile view applies viewer privacy rules.
  "public.can_read_profile_wall(uuid)": ["authenticated"], // RLS helper uses auth.uid(); dynamic profile privacy, accepted friends, bilateral blocks and deletion fence.
  "public.get_profile_wall(uuid, timestamp with time zone, uuid, integer)": [
    "authenticated"
  ], // Bounded keyset pages of permitted wall posts only; no anon or private-wall bypass.
  "public.get_private_messages(uuid, timestamp with time zone, uuid, integer)":
    ["authenticated"], // Only auth.uid() and an accepted, unblocked friend; bounded conversation pages.
  "public.get_private_conversations(timestamp with time zone, uuid, integer)": [
    "authenticated"
  ], // Only auth.uid() conversations with accepted, unblocked, active friends; bounded keyset pages and sanitized previews, never marks read.
  "public.get_social_unread()": ["authenticated"], // Only auth.uid() unread aggregates; accepted, unblocked conversations and valid incoming requests.
  "public.mark_private_messages_read(uuid, uuid)": ["authenticated"], // Only auth.uid(); verifies incoming message ownership, social/deletion locks and monotonic read watermark.
  "public.send_private_message(uuid, text, uuid)": ["authenticated"], // Sender is auth.uid(); accepted friendship, blocks, deletion fence, rate limit and idempotency checked server-side.
  "public.send_private_message_gif(uuid, text, uuid, text)": ["authenticated"], // Same conversation authorization, shared sender limits and idempotency; only allowlisted HTTPS GIPHY media URLs, no uploads.
  "public.send_private_message_image(uuid, text, uuid, text)": [
    "authenticated"
  ], // Authenticated image send through the same conversation rules and rate limits.
  "public.get_private_message_image(uuid)": ["authenticated"], // Scoped to the sender and recipient in a currently permitted conversation.
  "public.publish_profile_wall_post(uuid, text, text, text)": ["authenticated"], // Idempotent own posts only, bounded text/rate/count and owner-scoped private media.
  "public.delete_profile_wall_post(uuid)": ["authenticated"], // Author deletes only their own post; private attachment cleanup stays owner-scoped.
  "public.get_profile_details(text)": ["authenticated"], // Calls get_profile first; inventory, activity and favorites obey its collection privacy; mutual friends obey friendsVisible.
  "public.get_profile_active_auctions(uuid, jsonb, integer)": ["authenticated"], // Read-only bounded seller feed; collection privacy, bilateral blocks and deletion fences; no new bidding rights.
  "public.get_profile_engagement(uuid)": ["authenticated"], // Authenticated profile lookup; exposes aggregate counts and only the caller's like status, never viewer identities.
  "public.set_profile_like(uuid, boolean)": ["authenticated"], // Idempotent own like only, no self likes; bilateral blocks, unique pair and account deletion guards enforced.
  "public.update_profile_appearance_titled(text, text, uuid[], uuid, text, jsonb, text)":
    ["authenticated"], // Atomic own profile and unlocked title save; ban/deletion guards and existing appearance checks remain enforced. The standalone title helper is owner-only.
  "public.equip_pro_badge(integer)": ["authenticated"], // Only auth.uid() can select their own unlocked badge or return to automatic mode.
  "public.mark_player_titles_seen(text[])": ["authenticated"], // Marks only the caller's listed unlocks as seen; cannot grant, equip or acknowledge another player's titles.
  "public.update_profile_interests(jsonb)": ["authenticated"], // Bounded preferences update only auth.uid() after authenticated profile lookup.
  "public.update_profile_widgets(jsonb)": ["authenticated"], // Only auth.uid(); bounded titles, unique categories from live cards, no inventory writes.
  "public.update_profile_appearance(text, text, uuid[], uuid, text)": [
    "authenticated"
  ], // Reuses update_profile checks atomically; banner URL limited to the caller's avatars/banner raster file on the API origin.
  "public.get_profile_privacy()": ["authenticated"], // Reads the current player's privacy setting.
  "public.update_profile_appearance_framed(text, text, uuid[], uuid, text, jsonb)":
    ["authenticated"], // Own bounded crop metadata only; reuses atomic appearance/URL/deletion checks, no inventory or storage grant. Validated with Walid.
  "public.get_public_profile(uuid)": ["authenticated"], // Exposes the permitted public profile projection.
  "public.get_regular_pack_status()": ["authenticated"], // Reads the current player's pack timers.
  "public.get_referral_status()": ["authenticated"], // Reads only auth.uid()'s code, aggregate rewards and bonus balance.
  "public.get_my_referrals(integer, integer)": ["authenticated"], // Own paginated referrals only; blocks/deletion filtered, private booster counts hidden, no Auth metadata or email exposed.
  "public.get_referral_rank()": ["authenticated"], // Only auth.uid()'s verified-referral rank/percentile and aggregate player count; no other player's identity or referral count.
  "public.get_referral_leaderboard(integer, integer, text, boolean)": [
    "authenticated"
  ], // Public active referrers' aggregate verified counts only, max 100 rows. Accepted-friend scope, literal search and bilateral blocks preserve public global ranks; private count only for auth.uid(). No referral relationships, codes or Auth metadata exposed.
  "public.get_collection_leaderboard(integer, integer)": ["authenticated"], // Read-only bounded public collection scores; bans, deletion and bilateral blocks filtered. Private score/breakdown only for auth.uid(), no inventory or Auth metadata exposed.
  "public.get_collection_leaderboard(integer, integer, text, boolean)": [
    "authenticated"
  ], // Same score/visibility guards, max 100 rows; literal username search and accepted friends + self only. Ranks computed globally before filtering; private breakdown only for auth.uid().
  "public.get_shared_card(text)": ["anon", "authenticated"], // Public share token intentionally exposes the shared card projection.
  "public.get_trade_context(uuid)": ["authenticated"], // Reads a permitted trading context for the viewer.
  "public.get_trade_context_compact(uuid)": ["authenticated"], // Same friendship guard, compact trading inventories.
  "public.is_current_user_admin()": ["authenticated"], // RLS helper answers only whether the current player is an admin.
  "public.is_pseudo_available(text)": ["anon", "authenticated"], // Signup intentionally exposes only pseudo availability.
  "public.is_pseudo_required()": ["authenticated"], // Only auth.uid()'s pending OAuth username flag; no other profile data.
  "public.choose_pseudo(text, text)": ["authenticated"], // One-time username of auth.uid()'s own OAuth profile, signup rules, ban and deletion guards; referral attributed like signup.
  "public.keep_decision_pack_card(uuid)": ["authenticated"], // Player keeps their own eligible pack choice.
  "public.list_admin_card_categories()": ["authenticated"], // Admin catalogue access verifies administrator status.
  "public.list_auctions()": ["authenticated"], // Marketplace listing applies viewer visibility rules.
  "public.list_auctions_page(jsonb, integer)": ["authenticated"], // Bounded marketplace pages retain the current viewer's visibility rules.
  "public.list_blocked_users()": ["authenticated"], // Lists only the current player's blocks.
  "public.list_card_shares(integer)": ["authenticated"], // Lists only the current player's shares.
  "public.list_notifications(integer)": ["authenticated"], // Lists only the current player's notifications.
  "public.list_trade_offers()": ["authenticated"], // Lists trades involving the current player.
  "public.list_trade_offers_page(jsonb, integer)": ["authenticated"], // Bounded trade pages only include offers involving auth.uid().
  "public.list_wishlist(text)": ["authenticated"], // Wishlist read applies viewer privacy rules.
  "public.mark_notification_read(uuid)": ["authenticated"], // Player marks only their own notification.
  "public.mark_offline()": ["authenticated"], // Updates the current player's presence.
  "public.move_card_to_folder(uuid, uuid)": ["authenticated"], // Moves an owned card to an owned folder.
  "public.unlock_collection_cards(bigint, uuid[])": ["authenticated"], // Unlocks only the caller’s own non-auction copies after a count check.
  "public.lock_collection_cards(uuid[])": ["authenticated"], // Atomically locks the current player's selected cards that are not at auction.
  "public.move_cards_to_folder(uuid[], uuid)": ["authenticated"], // Atomically moves the current player's selected cards to an owned folder.
  "public.open_decision_pack()": ["authenticated"], // Opens the current player's available decision pack.
  "public.open_gta_sunset_booster(date)": ["authenticated"], // Opens one automatically earned credit per Paris calendar day.
  "public.open_regular_pack()": ["authenticated"], // Opens the current player's available regular pack.
  "public.place_bid(uuid, integer)": ["authenticated"], // Player bids with validated funds and auction state.
  "public.remove_friend(uuid)": ["authenticated"], // Player removes their own friendship.
  "public.report_user(uuid, text, text, uuid, text, boolean)": [
    "authenticated"
  ], // Creates a validated report under the current player's identity.
  "public.get_collection_groups_page(text, text[], text[], boolean, text, boolean, boolean, text, text, integer, integer, boolean, text, boolean, boolean)":
    ["authenticated"], // Read-only page of the caller's own collection groups (auth.uid()), bounded page size and validated sort.
  "public.get_collection_counts()": ["authenticated"], // Read-only distinct-group counters of the caller's own collection (auth.uid()).
  "public.get_collection_group_copies(text)": ["authenticated"], // Read-only copies of one group of the caller's own collection (auth.uid()), validated key.
  "public.get_collection_owned_copies(uuid[])": ["authenticated"], // Read-only all owned copies for at most 100 catalogue cards; caller's own collection only.
  "public.get_collection_selection(jsonb, text)": ["authenticated"], // Compact read of auth.uid()'s filtered collection/binder; no player-id argument.
  "public.discard_collection_selection(uuid[])": ["authenticated"], // Atomic destruction of at most 100,000 owned, eligible copies; same guards and credit as the existing endpoint.
  "public.get_collection_license_copies(text)": ["authenticated"], // Read-only count of the caller's own copies in one license.
  "public.consume_gif_verification(text)": ["authenticated"], // Ban check first, then the caller's own durable GIF verification quota (20/min, 200/day); returns only a public GIPHY rating.
  "public.report_card(uuid, text)": ["authenticated"], // Creates a validated catalogue-card report under the current player's identity.
  "public.respond_friend_request(uuid, boolean)": ["authenticated"], // Recipient responds to their own request.
  "public.respond_trade_offer(uuid, text)": ["authenticated"], // Trade participant responds with asset validation.
  "public.search_cards(text, integer)": ["authenticated"], // Game catalogue search for signed-in players.
  "public.search_users(text)": ["authenticated"], // Social search exposes permitted profile fields.
  "public.send_auction_chat_message(uuid, text, text)": ["authenticated"], // Eligible participant posts under their own identity.
  "public.send_friend_request(uuid)": ["authenticated"], // Creates a request from the current player.
  "public.set_collection_card_locked(uuid, boolean)": ["authenticated"], // Changes lock state only on owned cards.
  "public.set_profile_privacy(boolean)": ["authenticated"], // Changes only the current player's profile privacy.
  "public.toggle_auction_watch(uuid)": ["authenticated"], // Updates only the current player's watch subscription.
  "public.toggle_wishlist(uuid)": ["authenticated"], // Updates only the current player's wishlist.
  "public.touch_presence()": ["authenticated"], // Refreshes only the current player's presence.
  "public.unblock_user(uuid)": ["authenticated"], // Removes only the current player's block.
  "public.update_profile(text, text, uuid[], uuid)": ["authenticated"] // Updates only the current player's profile and owned showcase cards.
};
export default allowlist;
