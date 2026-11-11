// The "models" tab: which model a delegated child runs on, and the two slots the
// policy can point at.
//
// The rule the panel encodes: a delegated child inherits the caller's route unless
// the panel says otherwise. `card` lets each assistant carry its own choice, the two
// explicit policies apply one slot to everyone. Nothing here talks to a session —
// the store keeps the decision, and `lib/delegation.mjs` reads it when it starts a
// child.
//
// Providers, models and their reasoning efforts come from the host's own `llm`
// service through `GET /api/assistants/models`: the panel never hardcodes a model id.

import { createElement as h, useEffect, useState } from 'react';
import { getModels } from './api.js';

/** What decides a child's model, in the order the panel lists it. */
export const MODEL_POLICIES = Object.freeze(['inherit', 'card', 'advanced', 'simple']);

/** The two slots an assistant can be assigned. */
export const MODEL_TIERS = Object.freeze(['advanced', 'simple']);

/** One labelled control, matching the page's own form layout. */
const field = (label, control, extra = '') =>
  h(
    'label',
    { className: `da-field${extra === '' ? '' : ` ${extra}`}` },
    h('span', { className: 'da-field__label' }, label),
    control
  );

const select = (props, ...children) => h('select', { className: 'da-input', ...props }, ...children);

/** Providers of a catalog answer, always an array. */
function providersOf(catalog) {
  return Array.isArray(catalog?.providers) ? catalog.providers : [];
}

/**
 * The choices one route slot can offer.
 *
 * @param {object} catalog answer of `GET /api/assistants/models`
 * @param {object} route `{provider, model, effort}`
 * @returns {{providers: object[], models: object[], efforts: object[]}}
 */
export function routeOptions(catalog, route) {
  const providers = providersOf(catalog);
  const provider = providers.find((entry) => entry.id === (route?.provider ?? '')) ?? null;
  const models = Array.isArray(provider?.models) ? provider.models : [];
  const model = models.find((entry) => entry.id === (route?.model ?? '')) ?? null;
  const efforts = Array.isArray(model?.efforts) ? model.efforts : [];
  return { providers, models, efforts };
}

/**
 * Providers the select may offer: only the ones that actually advertise models.
 *
 * A registered provider with no models is not usable from here — unconfigured, or
 * its catalogue is unreachable — and offering it only fills the list with dead ends.
 * The provider already stored for this slot stays visible even when it is filtered
 * out, so a saved route never looks as if nothing were set.
 *
 * @param {object} catalog answer of `GET /api/assistants/models`
 * @param {object} route `{provider, model, effort}`
 * @returns {object[]} the providers to offer
 */
export function providerChoices(catalog, route) {
  const current = String(route?.provider ?? '');
  return providersOf(catalog).filter((entry) => {
    const models = Array.isArray(entry?.models) ? entry.models.length : 0;
    return models > 0 || entry?.id === current;
  });
}

/**
 * Choose a provider: the model and effort below it are no longer valid, so they are
 * cleared rather than left pointing at a route that does not exist.
 *
 * @param {object} models whole panel settings
 * @param {'advanced'|'simple'} tier slot to change
 * @param {string} providerId chosen provider
 * @returns {object} new settings
 */
export function withProvider(models, tier, providerId) {
  const current = models?.[tier] ?? {};
  const id = String(providerId ?? '');
  // Only fields the new provider invalidates are dropped: re-picking the same
  // provider must not wipe a model the person already chose.
  const same = id === String(current.provider ?? '');
  return {
    ...models,
    [tier]: {
      provider: id,
      model: same ? current.model ?? '' : '',
      effort: same ? current.effort ?? '' : ''
    }
  };
}

/**
 * Choose a model: the effort becomes the model's own default (empty means "whatever
 * the model advertises"), because an effort id from another model means nothing.
 *
 * @param {object} models whole panel settings
 * @param {'advanced'|'simple'} tier slot to change
 * @param {string} modelId chosen model
 * @returns {object} new settings
 */
export function withModel(models, tier, modelId) {
  const current = models?.[tier] ?? {};
  return { ...models, [tier]: { ...current, model: String(modelId ?? ''), effort: '' } };
}

/**
 * The tab body.
 *
 * @param {object} props `{t, models, onChange, saveSlot}`
 * @returns {object} element
 */
export function ModelsPanel({ t, models, onChange, saveSlot = null }) {
  const [catalog, setCatalog] = useState({ loading: true, available: false, providers: [], error: null });

  useEffect(() => {
    let alive = true;
    getModels()
      .then((answer) => {
        if (!alive) return;
        setCatalog({
          loading: false,
          available: answer?.available === true,
          providers: Array.isArray(answer?.providers) ? answer.providers : [],
          error: answer?.error ?? null
        });
      })
      .catch((failure) => {
        if (!alive) return;
        setCatalog({ loading: false, available: false, providers: [], error: String(failure?.message ?? failure) });
      });
    return () => {
      alive = false;
    };
  }, []);

  const settings = models ?? { policy: 'inherit', advanced: {}, simple: {} };
  const change = (next) => onChange(next);

  const note = catalog.loading
    ? t('models.loading')
    : catalog.available
      ? null
      : `${t('models.unavailable')}${catalog.error === null ? '' : ` (${catalog.error})`}`;

  return h(
    'section',
    { className: 'da-section' },
    h('p', { className: 'da-hint' }, t('models.hint')),
    note === null ? null : h('p', { className: 'da-hint' }, note),
    field(
      t('models.policy'),
      select({
        value: settings.policy ?? 'inherit',
        onChange: (event) => change({ ...settings, policy: event.target.value })
      },
      ...MODEL_POLICIES.map((policy) => h('option', { key: policy, value: policy }, t(`models.policy.${policy}`)))
      )
    ),
    ...MODEL_TIERS.map((tier) => {
      const route = settings[tier] ?? {};
      const options = routeOptions(catalog, route);
      return h(
        'fieldset',
        { key: tier, className: 'da-card da-card--form da-models__slot' },
        h('legend', { className: 'da-field__label' }, t(`models.tier.${tier}`)),
        field(
          t('models.provider'),
          select(
            {
              value: route.provider ?? '',
              disabled: !catalog.available,
              onChange: (event) => change(withProvider(settings, tier, event.target.value))
            },
            h('option', { value: '' }, t('models.notChosen')),
            ...providerChoices(catalog, route).map((provider) =>
              h('option', { key: provider.id, value: provider.id }, provider.name ?? provider.id)
            )
          )
        ),
        field(
          t('models.model'),
          select(
            {
              value: route.model ?? '',
              disabled: !catalog.available || (route.provider ?? '') === '',
              onChange: (event) => change(withModel(settings, tier, event.target.value))
            },
            h('option', { value: '' }, t('models.notChosen')),
            ...options.models.map((model) => h('option', { key: model.id, value: model.id }, model.name ?? model.id))
          )
        ),
        field(
          t('models.effort'),
          select(
            {
              value: route.effort ?? '',
              disabled: !catalog.available || options.efforts.length === 0,
              onChange: (event) => change({ ...settings, [tier]: { ...route, effort: event.target.value } })
            },
            h('option', { value: '' }, t('models.effortDefault')),
            ...options.efforts.map((effort) =>
              h(
                'option',
                { key: effort.id, value: effort.id },
                effort.id === options.models.find((entry) => entry.id === (route.model ?? ''))?.defaultEffort
                  ? `${effort.name ?? effort.id} (${t('models.effortModelDefault')})`
                  : effort.name ?? effort.id
              )
            )
          )
        )
      );
    }),
    // The page has ONE save button and each tab renders it: a tab that only edits
    // drafts and offers no way to save them loses the work at the first reload, which
    // is exactly what happened here.
    saveSlot === null || saveSlot === undefined ? null : h('div', { className: 'da-footer' }, saveSlot)
  );
}
