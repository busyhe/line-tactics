import { describe, it, expect } from 'vitest';
import { getBotMove } from './ai';
import { getValidMoves, processCaptures } from './gameLogic';
import { BoardState } from '../types';

const empty = (): BoardState =>
  Array(4)
    .fill(null)
    .map(() => Array(4).fill(null));

// Applies a move and returns how many pieces it captured.
const capturesFor = (
  board: BoardState,
  move: { from: { r: number; c: number }; to: { r: number; c: number } }
): number => {
  const next = board.map((row) => [...row]);
  const piece = next[move.from.r][move.from.c]!;
  next[move.from.r][move.from.c] = null;
  next[move.to.r][move.to.c] = piece;
  return processCaptures(next, move.to, piece).captured.length;
};

// Board where blue can capture a red by moving (2,1) -> (1,1), forming
// blue-blue-red on row 1. A second red keeps the game from being already won,
// so the capture is a genuine choice rather than a no-op.
const captureSetup = (): BoardState => {
  const board = empty();
  board[1][0] = 'blue';
  board[2][1] = 'blue';
  board[1][2] = 'red';
  board[3][3] = 'red';
  return board;
};

describe('getBotMove', () => {
  it('returns null when the bot has no legal moves', () => {
    const board = empty();
    board[0][0] = 'blue';
    board[0][1] = 'red';
    board[1][0] = 'red';
    expect(getBotMove(board, 'blue', 'easy')).toBeNull();
  });

  it('easy returns a legal move for the bot', () => {
    const board = captureSetup();
    const move = getBotMove(board, 'blue', 'easy');
    expect(move).not.toBeNull();
    expect(board[move!.from.r][move!.from.c]).toBe('blue');
    expect(
      getValidMoves(board, move!.from).some(
        (m) => m.r === move!.to.r && m.c === move!.to.c
      )
    ).toBe(true);
  });

  it('medium prefers a capturing move when one is available', () => {
    const board = captureSetup();
    const move = getBotMove(board, 'blue', 'medium');
    expect(move).not.toBeNull();
    expect(capturesFor(board, move!)).toBeGreaterThan(0);
  });

  it('hard (minimax) also takes the available capture', () => {
    const board = captureSetup();
    const move = getBotMove(board, 'blue', 'hard');
    expect(move).not.toBeNull();
    expect(capturesFor(board, move!)).toBeGreaterThan(0);
  });
});
