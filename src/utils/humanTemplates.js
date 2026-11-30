// The templates a Human batch can use: the organization's active templates (stored as schema
// configurations), plus the built-in standard template when none of them is the default.
//
// The upload APIs identify a template by name only (`schema_name`); an empty name means "the
// organization's default, or the standard layout when there is none".

export const STANDARD_TEMPLATE = { id: 'standard', label: '', name: 'Standard template', isDefault: false, config: null };
// Chosen explicitly when the list cannot be loaded: nothing is named, so the server applies its default.
export const ORG_DEFAULT_CHOICE = { id: 'org-default', label: '', name: 'Your organization’s default' };

const fromConfig = (config) => ({
  id: config.id || config.label,
  label: config.label,
  name: config.label,
  isDefault: !!config.is_default,
  config,
});

export const templateOptions = (configs = []) => {
  const options = (Array.isArray(configs) ? configs : [])
    .filter((config) => config && config.label && config.is_active !== false)
    .map(fromConfig)
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  return options.some((option) => option.isDefault) ? options : [STANDARD_TEMPLATE, ...options];
};

// What a saved choice means against the current list.
// -> { status: 'default', option }  nothing chosen yet: the default is preselected
//    { status: 'ok', option }
//    { status: 'missing', option: null }  the chosen template is no longer offered
export const resolveTemplateChoice = (options, choice) => {
  const fallback = options.find((option) => option.isDefault) || options[0] || null;
  if (!choice) return { status: 'default', option: fallback };
  if (choice.id === ORG_DEFAULT_CHOICE.id) return { status: 'ok', option: fallback };
  const option = options.find((item) => item.label === choice.label)
    // renamed: the same template under a new name
    || options.find((item) => item.config && item.id === choice.id);
  return option ? { status: 'ok', option } : { status: 'missing', option: null };
};

export const templateChoiceOf = (option, ownerId) => ({ ownerId, id: option.id, label: option.label, name: option.name });
