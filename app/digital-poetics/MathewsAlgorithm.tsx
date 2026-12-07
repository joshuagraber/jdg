import {
	useMathewsAlgorithm,
	type MathewsAlgorithmWorkbenchProps,
	type MathewsResultsPanelProps,
} from '@joshuagraber/digital-poetics'
import { useEffect, useId } from 'react'
import { i18n } from '#app/i18n/index.ts'

function renderSetLine(set: string[]) {
	const compact = set
		.map((item) => item.trim())
		.filter((item) => item.length > 0)
	return compact.length > 0 ? compact.join(' ') : '...'
}

function MathewsResultsPanel({
	title,
	shiftedTable,
	derivedSets,
	readDirectionLabel,
}: MathewsResultsPanelProps) {
	return (
		<section className="dipo-mathews__panel" aria-label={title}>
			<h3 className="dipo-mathews__panel-title">{title}</h3>
			<p className="dipo-mathews__panel-subtitle">{readDirectionLabel}</p>

			<div className="dipo-mathews__table-wrap">
				<table className="dipo-mathews__table" role="table">
					<caption className="dipo-visually-hidden">
						{i18n._('Shifted table')}
					</caption>
					<tbody>
						{shiftedTable.map((row, rowIndex) => (
							<tr key={`shifted-row-${rowIndex}`}>
								{row.map((cell, cellIndex) => (
									<td key={`shifted-cell-${rowIndex}-${cellIndex}`}>
										{cell || '·'}
									</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
			</div>

			<ol className="dipo-mathews__sets-list">
				{derivedSets.map((set, setIndex) => (
					<li key={`set-${setIndex}`}>{renderSetLine(set)}</li>
				))}
			</ol>
		</section>
	)
}

function formatValidationError(error: string | undefined) {
	switch (error) {
		case 'At least two sets are required.':
			return i18n._('At least two sets are required.')
		case 'Each set must have at least two elements.':
			return i18n._('Each set must have at least two elements.')
		case 'All sets must contain the same number of elements.':
			return i18n._('All sets must contain the same number of elements.')
		default:
			return i18n._('Check the input sets.')
	}
}

export default function MathewsAlgorithmWorkbench({
	className,
	initialSession,
	initialSize,
	onSessionChange,
}: MathewsAlgorithmWorkbenchProps) {
	const fieldId = useId()
	const {
		size,
		shiftPasses,
		table,
		outputs,
		validation,
		setSize,
		setShiftPasses,
		updateCell,
		clearTable,
		loadSample,
		stats,
		exportSession,
	} = useMathewsAlgorithm({
		initialSession,
		initialSize,
	})

	useEffect(() => {
		if (!onSessionChange) {
			return
		}
		onSessionChange(exportSession())
	}, [exportSession, onSessionChange])

	return (
		<div className={`dipo-mathews ${className || ''}`}>
			<header className="dipo-mathews__header">
				<h2 className="dipo-mathews__title">
					{i18n._("Mathews' Algorithm Workbench")}
				</h2>
				<p className="dipo-mathews__subtitle">
					{i18n._(
						'Fill the table with equivalent elements. This workbench applies both operations from the essay: shift-left then read down, and shift-right then read up.',
					)}
				</p>
				<p className="dipo-mathews__meta">
					{i18n._(
						'With {size} sets, the algorithm generates {derived} derived sets. Shift passes: {shiftPasses}.',
						{ size, derived: size * 2, shiftPasses },
					)}
				</p>
			</header>

			<section
				className="dipo-mathews__controls"
				aria-label={i18n._('Algorithm controls')}
			>
				<label htmlFor={fieldId} className="dipo-mathews__label">
					{i18n._('Table size')}
				</label>
				<input
					id={fieldId}
					type="number"
					min={2}
					max={10}
					value={size}
					onChange={(event) => setSize(Number(event.target.value))}
					className="dipo-mathews__size-input"
				/>
				<label htmlFor={`${fieldId}-passes`} className="dipo-mathews__label">
					{i18n._('Shift passes')}
				</label>
				<input
					id={`${fieldId}-passes`}
					type="number"
					min={1}
					max={10}
					value={shiftPasses}
					onChange={(event) => setShiftPasses(Number(event.target.value))}
					className="dipo-mathews__size-input"
				/>

				<button
					type="button"
					className="dipo-btn dipo-btn--secondary dipo-btn--small"
					onClick={loadSample}
				>
					{i18n._('Load sample')}
				</button>
				<button
					type="button"
					className="dipo-btn dipo-btn--ghost dipo-btn--small"
					onClick={clearTable}
				>
					{i18n._('Clear table')}
				</button>

				<div className="dipo-mathews__stats" aria-live="polite">
					<span>
						{i18n._('{filled}/{total} cells filled', {
							filled: stats.filledCells,
							total: stats.totalCells,
						})}
					</span>
					<span>{Math.round(stats.fillRatio * 100)}%</span>
				</div>
			</section>

			<p className="dipo-mathews__guidance" aria-live="polite">
				{stats.meetsHeterogeneityGuideline
					? i18n._(
							'Distinct elements: {unique}/{threshold} recommended (meets Mathews heterogeneity guideline for n={size}).',
							{
								unique: stats.uniqueElements,
								threshold: stats.heterogeneityThreshold,
								size,
							},
						)
					: i18n._(
							'Distinct elements: {unique}/{threshold} recommended (below Mathews heterogeneity guideline for n={size}).',
							{
								unique: stats.uniqueElements,
								threshold: stats.heterogeneityThreshold,
								size,
							},
						)}
			</p>

			{!validation.isValid && (
				<p className="dipo-mathews__error" role="alert">
					{formatValidationError(validation.error)}
				</p>
			)}

			<section
				className="dipo-mathews__editor"
				aria-label={i18n._('Input sets table')}
			>
				<table
					className="dipo-mathews__table dipo-mathews__table--editor"
					role="table"
				>
					<caption className="dipo-visually-hidden">
						{i18n._('Input sets for Mathews algorithm')}
					</caption>
					<tbody>
						{table.map((row, rowIndex) => (
							<tr key={`row-${rowIndex}`}>
								{row.map((value, columnIndex) => (
									<td key={`cell-${rowIndex}-${columnIndex}`}>
										<input
											type="text"
											value={value}
											onChange={(event) =>
												updateCell(rowIndex, columnIndex, event.target.value)
											}
											aria-label={i18n._('Set {set}, element {element}', {
												set: rowIndex + 1,
												element: columnIndex + 1,
											})}
											className="dipo-mathews__cell-input"
											placeholder={`r${rowIndex + 1}c${columnIndex + 1}`}
										/>
									</td>
								))}
							</tr>
						))}
					</tbody>
				</table>
			</section>

			<section
				className="dipo-mathews__results"
				aria-label={i18n._('Algorithm output')}
			>
				<MathewsResultsPanel
					title={i18n._('Shift Left')}
					shiftedTable={outputs.leftShiftedTable}
					derivedSets={outputs.leftReadDown}
					readDirectionLabel={i18n._('Columns read downward')}
				/>
				<MathewsResultsPanel
					title={i18n._('Shift Right')}
					shiftedTable={outputs.rightShiftedTable}
					derivedSets={outputs.rightReadUp}
					readDirectionLabel={i18n._('Columns read upward')}
				/>
			</section>
		</div>
	)
}
