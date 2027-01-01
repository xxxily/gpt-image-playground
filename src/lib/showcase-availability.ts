import { loadConfig, type AppConfig } from './config';
import { loadImageFormPreferences, type ImageFormPreferences } from './form-preferences';
import { getImageReferenceConstraints } from './image-reference-limits';
import { getAllImageModels, getImageModel } from './model-registry';
import { getProviderCredentialConfig } from './provider-config';
import {
    extractCustomImageModelsFromCatalog,
    findImageEndpoint,
    getImageEndpoints
} from './provider-model-catalog';
import { isExecutableShowcaseCase } from './showcase';
import type { ShowcaseCatalog, ShowcaseTopic } from './showcase';
import { getShowcaseCases } from './showcase-client';
import { evaluateShowcaseModelCompatibility } from './showcase-recipe';

export type ShowcaseTopicAvailability = 'ready' | 'compatible-unconfigured' | 'needs-compatible-model' | 'read-only';

function resolveEndpointId(config: AppConfig, modelId: string, providerEndpointId?: string): string | undefined {
    const customModels = extractCustomImageModelsFromCatalog(config.providerEndpoints, config.modelCatalog);
    const model = getImageModel(modelId, customModels);
    if (model.instanceId) return model.instanceId;
    return findImageEndpoint(config.providerEndpoints, model.provider, providerEndpointId)?.id;
}

function hasCredentials(config: AppConfig, modelId: string, providerEndpointId?: string): boolean {
    const customModels = extractCustomImageModelsFromCatalog(config.providerEndpoints, config.modelCatalog);
    const model = getImageModel(modelId, customModels);
    return Boolean(
        getProviderCredentialConfig(
            config,
            model.provider,
            resolveEndpointId(config, modelId, providerEndpointId)
        ).apiKey
    );
}

function hasAnyCredentials(config: AppConfig, modelId: string): boolean {
    const customModels = extractCustomImageModelsFromCatalog(config.providerEndpoints, config.modelCatalog);
    const model = getImageModel(modelId, customModels);
    if (model.instanceId) return hasCredentials(config, modelId, model.instanceId);
    return getImageEndpoints(config.providerEndpoints, model.provider).some((endpoint) =>
        Boolean(getProviderCredentialConfig(config, model.provider, endpoint.id).apiKey)
    );
}

function isRecipeCompatible(
    config: AppConfig,
    modelId: string,
    catalog: ShowcaseCatalog,
    topic: ShowcaseTopic
): boolean {
    const customModels = extractCustomImageModelsFromCatalog(config.providerEndpoints, config.modelCatalog);
    const model = getImageModel(modelId, customModels);
    return getShowcaseCases(catalog, topic)
        .filter(isExecutableShowcaseCase)
        .some((showcaseCase) => {
            const constraints = getImageReferenceConstraints(model.id, {
                customImageModels: customModels,
                outputCount: showcaseCase.recipe.output?.n ?? 1
            });
            return evaluateShowcaseModelCompatibility(showcaseCase.recipe, {
                id: model.id,
                label: model.label,
                supportsEditing: model.supportsEditing,
                supportsMask: model.supportsMask,
                supportsCustomSize: model.supportsCustomSize,
                maxReferenceImages: constraints.maxImages
            }).compatible;
        });
}

export function getShowcaseTopicAvailability(
    catalog: ShowcaseCatalog,
    topic: ShowcaseTopic,
    config: AppConfig,
    preferences: ImageFormPreferences
): ShowcaseTopicAvailability {
    const executableCases = getShowcaseCases(catalog, topic).filter(isExecutableShowcaseCase);
    if (executableCases.length === 0) return 'read-only';

    const currentModelId = String(preferences.model);
    if (
        isRecipeCompatible(config, currentModelId, catalog, topic) &&
        hasCredentials(config, currentModelId, preferences.providerInstanceId)
    ) {
        return 'ready';
    }

    const customModels = extractCustomImageModelsFromCatalog(config.providerEndpoints, config.modelCatalog);
    const compatibleModels = getAllImageModels(customModels).filter((model) =>
        isRecipeCompatible(config, model.id, catalog, topic)
    );
    return compatibleModels.some((model) => hasAnyCredentials(config, model.id))
        ? 'compatible-unconfigured'
        : 'needs-compatible-model';
}

export function readShowcaseTopicAvailability(
    catalog: ShowcaseCatalog,
    topic: ShowcaseTopic
): ShowcaseTopicAvailability {
    return getShowcaseTopicAvailability(catalog, topic, loadConfig(), loadImageFormPreferences());
}
