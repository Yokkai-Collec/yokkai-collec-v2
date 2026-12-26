"use client";
import { useTranslations } from "next-intl";

import Image from "next/image";
import Link from "next/link";
import { useId, useState, type CSSProperties } from "react";
import type { ProfileStyle } from "@/lib/ui/profile-style";
import {
  AVATAR_FRAMES,
  NAME_FONTS,
  NAME_COLORS,
  nameFontVariables,
  NAME_EFFECTS,
  STYLE_BADGES,
  nameStyleVariables,
  showcaseColorVariables
} from "@/lib/ui/profile-style";

import { AvatarDecoration } from "@/components/avatar-decoration";
import { useProAccess, useProMembershipStatus } from "@/components/pro-access";
import { StyledPlayerName } from "@/components/styled-player-name";
import { DecorativeBadge } from "@/components/decorative-badge";
import { ShowcaseStyleFields } from "@/components/showcase-style-fields";

import {
  ProfileAvatarSample,
  ProfileShowcaseSample,
  ProfileStyleSelectionCheck
} from "@/components/profile-style-samples";

function hexToRgb(hex: string) {
  const value = /^#[a-f\d]{6}$/i.test(hex) ? hex.slice(1) : "000000";
  return [0, 2, 4].map(offset =>
    Number.parseInt(value.slice(offset, offset + 2), 16)
  );
}

function rgbToHex(values: number[]) {
  return `#${values
    .map(value =>
      Math.min(255, Math.max(0, Math.round(value)))
        .toString(16)
        .padStart(2, "0")
    )
    .join("")}`;
}

function RgbColorControl({
  label,
  value,
  onChange
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const t = useTranslations();
  const rgb = hexToRgb(value);
  return (
    <div className="yk-style-rgb-control">
      <div className="yk-style-rgb-heading">
        <span>{label}</span>
        <output>{value.toUpperCase()}</output>
        <input
          type="color"
          value={value}
          aria-label={t("profileUi.colorPicker", { label })}
          onChange={event => onChange(event.target.value)}
        />
      </div>
      <div className="yk-style-swatches">
        {NAME_COLORS.map(swatch => (
          <button
            type="button"
            key={swatch.value}
            style={{ "--swatch": swatch.value } as CSSProperties}
            aria-label={t("profileUi.chooseSwatch", {
              label,
              color: swatch.value
            })}
            aria-pressed={value.toLowerCase() === swatch.value}
            onClick={() => onChange(swatch.value)}
          />
        ))}
      </div>
      <div className="yk-style-rgb-values">
        {(["R", "G", "B"] as const).map((channel, index) => (
          <label key={channel}>
            <input
              type="number"
              min="0"
              max="255"
              inputMode="numeric"
              aria-label={t("profileUi.colorChannel", { label, channel })}
              value={rgb[index]}
              onChange={event => {
                const next = [...rgb];
                next[index] = Number(event.target.value);
                onChange(rgbToHex(next));
              }}
            />
            <span>{channel}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

const styleTabs = [
  "font",
  "effect",
  "colors",
  "frames",
  "badges",
  "showcase"
] as const;
type StyleTab = (typeof styleTabs)[number];

const frameFilters = [
  "all",
  "recent",
  "cosmos",
  "nature",
  "fantasy",
  "pop"
] as const;
type FrameFilter = (typeof frameFilters)[number];

const contexts = ["pulls", "ranking", "auction", "wall"] as const;

type IconName = StyleTab | (typeof contexts)[number] | "none" | "compare";

function StyleIcon({ name }: { name: IconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.75"
      fill="none"
      aria-hidden="true"
    >
      <use href={`/assets/profile-style-icons.svg#${name}`} />
    </svg>
  );
}

export function ProfileStyleFields({
  value,
  onChange,
  busy,
  name,
  avatarUrl,
  bannerUrl,
  showShowcase = true
}: {
  value: ProfileStyle;
  onChange: (value: ProfileStyle) => void;
  busy: boolean;
  name: string;
  avatarUrl?: string | null;
  bannerUrl?: string;
  showShowcase?: boolean;
}) {
  const t = useTranslations();
  const pro = useProAccess();
  const membership = useProMembershipStatus();
  const [tab, setTab] = useState<StyleTab>("font");
  const [expanded, setExpanded] = useState(false);
  const [withPortrait, setWithPortrait] = useState(true);
  const [frameFilter, setFrameFilter] = useState<FrameFilter>("all");
  const [previewFrame, setPreviewFrame] =
    useState<ProfileStyle["avatarFrame"]>();
  const visibleFrames = AVATAR_FRAMES.filter(
    frame =>
      frameFilter === "all" ||
      (frameFilter === "recent" ? frame.isNew : frame.category === frameFilter)
  );
  const scope = useId();
  const tabs = styleTabs.filter(key => showShowcase || key !== "showcase");
  const panel = (key: StyleTab) => ({
    role: "tabpanel",
    id: `${scope}-panel-${key}`,
    "aria-labelledby": `${scope}-tab-${key}`,
    hidden: tab !== key
  });
  const optionLabel = (group: "fonts" | "effects" | "badges", id: string) =>
    t(`profileUi.${group}${id[0].toUpperCase()}${id.slice(1)}`);
  const cosmetics = { active: true, style: value };
  return (
    <section
      className="yk-style-embedded"
      aria-label={t("profileUi.profileStyleSettings")}
      style={showcaseColorVariables(value) as CSSProperties}
    >
      {!pro && (
        <p className="yk-style-trial-note" role="status">
          {membership === true
            ? t("profileUi.proStyleUnavailable")
            : membership === null
              ? t("profileUi.membershipUnavailable")
              : t.rich("profileUi.styleTrial", {
                  pro: chunks => <Link href="/premium">{chunks}</Link>
                })}
        </p>
      )}
      <div className="yk-style-workspace">
        <fieldset disabled={busy} className="yk-style-embedded-fields">
          <legend className="sr-only">
            {t("profileUi.profileStyleSettings")}
          </legend>
          <div
            className="yk-style-tabs"
            role="tablist"
            aria-label={t("profileUi.profileStyleSettings")}
          >
            {tabs.map((key, index) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`${scope}-tab-${key}`}
                aria-controls={`${scope}-panel-${key}`}
                aria-selected={tab === key}
                tabIndex={tab === key ? 0 : -1}
                onClick={() => setTab(key)}
                onKeyDown={event => {
                  const next = {
                    ArrowRight: index + 1,
                    ArrowLeft: index - 1,
                    Home: 0,
                    End: tabs.length - 1
                  }[event.key];
                  if (next === undefined) return;
                  event.preventDefault();
                  const target = tabs[(next + tabs.length) % tabs.length];
                  setTab(target);
                  document.getElementById(`${scope}-tab-${target}`)?.focus();
                }}
              >
                <StyleIcon name={key} />
                {t(`profileUi.styleTabs.${key}`)}
              </button>
            ))}
          </div>
          <div className="yk-style-controls">
            <div {...panel("font")}>
              <fieldset>
                <legend>{t("profileUi.chooseYourFont")}</legend>
                <div className="yk-style-font-grid">
                  {NAME_FONTS.map(font => (
                    <button
                      type="button"
                      key={font.id}
                      className="yk-style-option yk-style-font-option"
                      aria-label={t("profileUi.profileFont", {
                        label: optionLabel("fonts", font.id)
                      })}
                      aria-pressed={value.font === font.id}
                      style={nameFontVariables(font) as CSSProperties}
                      onClick={() => onChange({ ...value, font: font.id })}
                    >
                      <span aria-hidden="true">Abc</span>
                      <small>{optionLabel("fonts", font.id)}</small>
                      {value.font === font.id && <ProfileStyleSelectionCheck />}
                    </button>
                  ))}
                </div>
              </fieldset>
            </div>
            <div {...panel("effect")}>
              <fieldset>
                <legend>{t("profileUi.chooseYourEffect")}</legend>
                <div className="yk-style-effect-grid">
                  {NAME_EFFECTS.map(effect => (
                    <button
                      type="button"
                      key={effect.id}
                      className="yk-style-option"
                      aria-label={t("profileUi.nameEffect", {
                        label: optionLabel("effects", effect.id)
                      })}
                      aria-pressed={value.effect === effect.id}
                      onClick={() => onChange({ ...value, effect: effect.id })}
                    >
                      <span
                        className="yk-style-name"
                        data-name-effect={effect.id}
                        style={
                          nameStyleVariables({
                            ...value,
                            font: "modern",
                            effect: effect.id
                          }) as CSSProperties
                        }
                      >
                        {optionLabel("effects", effect.id)}
                      </span>
                      {value.effect === effect.id && (
                        <ProfileStyleSelectionCheck />
                      )}
                    </button>
                  ))}
                </div>
              </fieldset>
            </div>
            <div {...panel("colors")}>
              <fieldset>
                <legend>{t("profileUi.nameColors")}</legend>
                <p className="yk-style-help">{t("profileUi.nameColorHint")} </p>
                <div className="yk-style-custom-colors">
                  <RgbColorControl
                    label={t("profileUi.primary")}
                    value={value.color}
                    onChange={color => onChange({ ...value, color })}
                  />
                  <RgbColorControl
                    label={t("profileUi.accent")}
                    value={value.secondary}
                    onChange={secondary => onChange({ ...value, secondary })}
                  />
                </div>
              </fieldset>
            </div>
            <div {...panel("badges")}>
              <fieldset>
                <legend>
                  {t("profileUi.decorativeBadgeCount", {
                    count: value.badges.length
                  })}
                </legend>
                <div className="yk-style-badge-grid">
                  {STYLE_BADGES.map(badge => (
                    <button
                      type="button"
                      key={badge.id}
                      className="yk-style-option yk-style-badge-option"
                      aria-label={t("profileUi.decorativeBadge", {
                        label: optionLabel("badges", badge.id)
                      })}
                      title={optionLabel("badges", badge.id)}
                      aria-pressed={value.badges.includes(badge.id)}
                      disabled={
                        value.badges.length >= 3 &&
                        !value.badges.includes(badge.id)
                      }
                      onClick={() =>
                        onChange({
                          ...value,
                          badges: value.badges.includes(badge.id)
                            ? value.badges.filter(id => id !== badge.id)
                            : [...value.badges, badge.id]
                        })
                      }
                    >
                      <DecorativeBadge badge={badge.id} decorative />
                      {value.badges.includes(badge.id) && (
                        <ProfileStyleSelectionCheck />
                      )}
                    </button>
                  ))}
                </div>
              </fieldset>
            </div>
            <div {...panel("frames")} className="yk-frame-panel">
              <fieldset>
                <legend className="yk-frame-heading">
                  <span>{t("profileUi.avatarFrame")}</span>
                  <label>
                    <input
                      type="checkbox"
                      checked={withPortrait}
                      onChange={event => setWithPortrait(event.target.checked)}
                    />
                    {t("profileUi.withPortrait")}
                  </label>
                </legend>
                <div
                  className="yk-frame-filters"
                  role="group"
                  aria-label={t("profileUi.filterFrames")}
                >
                  {frameFilters.map(filter => (
                    <button
                      type="button"
                      key={filter}
                      aria-pressed={frameFilter === filter}
                      onClick={() => setFrameFilter(filter)}
                    >
                      {t(`profileUi.frameFilters.${filter}`)}
                    </button>
                  ))}
                </div>
                <div
                  key={frameFilter}
                  className="yk-style-frame-grid"
                  data-portrait={withPortrait}
                >
                  {visibleFrames.map(frame => {
                    const label = t(`profileUi.frameNames.${frame.id}`);
                    return (
                      <button
                        type="button"
                        key={frame.id}
                        className="yk-style-option yk-style-visual-option"
                        aria-label={
                          frame.id === "none"
                            ? t("profileUi.noAvatarFrame")
                            : t("profileUi.frameLabel", { label })
                        }
                        aria-pressed={
                          (value.avatarFrame ?? "none") === frame.id
                        }
                        onPointerEnter={() => setPreviewFrame(frame.id)}
                        onPointerLeave={() => setPreviewFrame(undefined)}
                        onFocus={() => setPreviewFrame(frame.id)}
                        onBlur={() => setPreviewFrame(undefined)}
                        onClick={() =>
                          onChange({ ...value, avatarFrame: frame.id })
                        }
                      >
                        <span
                          className="yk-style-frame-sample"
                          data-avatar-frame={frame.id}
                          aria-hidden="true"
                        >
                          <span className="yk-style-profile-preview-avatar">
                            <ProfileAvatarSample
                              name={name}
                              image={avatarUrl}
                            />
                            <AvatarDecoration
                              frame={frame.id}
                              compact
                              play={
                                frame.id === value.avatarFrame ||
                                frame.id === previewFrame
                              }
                            />
                            {frame.id === "none" && !withPortrait && (
                              <StyleIcon name="none" />
                            )}
                          </span>
                        </span>
                        <small>{label}</small>
                        {(value.avatarFrame ?? "none") === frame.id && (
                          <ProfileStyleSelectionCheck />
                        )}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            </div>
            {showShowcase && (
              <div {...panel("showcase")}>
                <ShowcaseStyleFields
                  value={value}
                  onChange={onChange}
                  busy={busy}
                />
              </div>
            )}
          </div>
        </fieldset>
        <aside className="yk-style-preview-column">
          <div
            className="yk-style-profile-preview"
            aria-label={t("profileUi.profileStylePreview")}
            data-profile-theme="default"
            data-avatar-frame={value.avatarFrame ?? "none"}
            data-showcase-effect={value.showcaseEffect ?? "none"}
          >
            <div className="yk-style-profile-preview-banner" aria-hidden="true">
              {bannerUrl && <Image src={bannerUrl} fill unoptimized alt="" />}
            </div>
            <div className="yk-style-preview-info">
              <span className="yk-style-preview-eyebrow">
                {t("profileUi.livepreview")}
              </span>
              <span className="yk-style-status">
                {membership === true
                  ? t("profileUi.proactive")
                  : membership === false
                    ? t("profileUi.previewonly")
                    : t("profileUi.statusunavailable")}
              </span>
            </div>
            <div className="yk-style-profile-preview-body">
              <div
                className="yk-style-profile-preview-avatar"
                aria-hidden="true"
              >
                <ProfileAvatarSample name={name} image={avatarUrl} />
                <AvatarDecoration frame={value.avatarFrame} />
              </div>
              <div className="yk-style-identity" aria-live="polite">
                <StyledPlayerName name={name} cosmetics={cosmetics} />
              </div>
              <button
                type="button"
                className="yk-style-compare"
                aria-expanded={expanded}
                aria-label={t("profileUi.previewCompare")}
                aria-controls={`${scope}-contexts`}
                onClick={() => setExpanded(!expanded)}
              >
                <StyleIcon name="compare" />
              </button>
            </div>
            {showShowcase && tab === "showcase" ? (
              <ProfileShowcaseSample />
            ) : (
              <div
                id={`${scope}-contexts`}
                className="yk-style-contexts"
                data-expanded={expanded}
              >
                <h3>{t("profileUi.previewContexts")}</h3>
                {contexts.map(context => (
                  <div key={context} data-example={context}>
                    <span>
                      <StyleIcon name={context} />
                      {t(`profileUi.styleExamples.${context}`)}
                    </span>
                    <StyledPlayerName name={name} cosmetics={cosmetics} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}
