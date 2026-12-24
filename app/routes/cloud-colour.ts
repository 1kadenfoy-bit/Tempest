// The mark beside "Clear" and "In cloud" on a trip's page (Routes), in the
// Clouds layer's own colours.
import tokens from '../../design/tokens.json';

const [cloud] = tokens.data.layerChips.clouds, [, , , sky] = tokens.data.temperature.dark;
export const cloudColour = (inIt: boolean): string => (inIt ? cloud! : sky!);
