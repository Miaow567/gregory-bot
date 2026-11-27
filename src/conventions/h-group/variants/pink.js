import { CLUE } from '../../../constants.js';
import { variantRegexes } from '../../../variants.js';

/**
 * Pink Promise applies to the resolved focus of a rank clue, even when the
 * convention selects an older card instead of the leftmost new touch.
 * @param {import('../../h-group.js').default} game
 * @param {import('../../../types.js').BaseClue} clue
 * @param {number} order
 */
export function pinkPromise(game, clue, order) {
	const { state, common } = game;
	if (clue.type !== CLUE.RANK || !state.includesVariant(variantRegexes.pinkish))
		return false;

	const thought = common.thoughts[order];
	const matching = thought.possible.intersect(thought.possible.filter(id => id.rank === clue.value));
	if (matching.length === 0)
		return false;

	common.updateThoughts(order, draft => {
		const inferred = draft.inferred.intersect(matching);
		draft.inferred = inferred.length ? inferred : matching;
		draft.info_lock = draft.inferred;
	});
	return true;
}
