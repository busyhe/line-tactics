import { describe, it, expect } from 'vitest';
import {
  createInitialBoard,
  getValidMoves,
  countPieces,
  hasAnyValidMoves,
  isValidBoard,
  isValidPoint,
  processCaptures,
} from './gameLogic';
import { BoardState } from '../types';

const empty = (): BoardState =>
  Array(4)
    .fill(null)
    .map(() => Array(4).fill(null));

describe('createInitialBoard', () => {
  it('places 4 red on the top row and 4 blue on the bottom row', () => {
    const board = createInitialBoard();
    expect(board[0]).toEqual(['red', 'red', 'red', 'red']);
    expect(board[3]).toEqual(['blue', 'blue', 'blue', 'blue']);
    expect(board[1]).toEqual([null, null, null, null]);
    expect(countPieces(board, 'red')).toBe(4);
    expect(countPieces(board, 'blue')).toBe(4);
  });
});

describe('getValidMoves', () => {
  it('only allows moves into adjacent empty orthogonal cells', () => {
    const board = empty();
    board[1][1] = 'red';
    const moves = getValidMoves(board, { r: 1, c: 1 });
    expect(moves).toEqual(
      expect.arrayContaining([
        { r: 0, c: 1 },
        { r: 2, c: 1 },
        { r: 1, c: 0 },
        { r: 1, c: 2 },
      ])
    );
    expect(moves).toHaveLength(4);
  });

  it('does not allow moving onto occupied cells or off the board', () => {
    const board = empty();
    board[0][0] = 'red';
    board[0][1] = 'blue'; // blocks the right
    const moves = getValidMoves(board, { r: 0, c: 0 });
    // From a corner, only down is available (right is blocked, up/left off-board)
    expect(moves).toEqual([{ r: 1, c: 0 }]);
  });
});

describe('hasAnyValidMoves', () => {
  it('is true for the initial board', () => {
    expect(hasAnyValidMoves(createInitialBoard(), 'red')).toBe(true);
  });

  it('is false when every piece is boxed in', () => {
    // A red piece in the corner surrounded by blues has no move.
    const board = empty();
    board[0][0] = 'red';
    board[0][1] = 'blue';
    board[1][0] = 'blue';
    expect(hasAnyValidMoves(board, 'red')).toBe(false);
  });
});

describe('isValidPoint', () => {
  it('accepts in-bounds integer points', () => {
    expect(isValidPoint({ r: 0, c: 3 })).toBe(true);
  });
  it('rejects out-of-range, non-integer, or malformed points', () => {
    expect(isValidPoint({ r: -1, c: 0 })).toBe(false);
    expect(isValidPoint({ r: 4, c: 0 })).toBe(false);
    expect(isValidPoint({ r: 1.5, c: 0 })).toBe(false);
    expect(isValidPoint({ r: 0 })).toBe(false);
    expect(isValidPoint(null)).toBe(false);
    expect(isValidPoint('nope')).toBe(false);
  });
});

describe('isValidBoard', () => {
  it('accepts a well-formed board', () => {
    expect(isValidBoard(createInitialBoard())).toBe(true);
  });
  it('rejects wrong size, wrong cell values, or non-arrays', () => {
    expect(isValidBoard(null)).toBe(false);
    expect(isValidBoard([[null]])).toBe(false);
    const bad = empty() as unknown[][];
    bad[0][0] = 'green';
    expect(isValidBoard(bad)).toBe(false);
  });
});

describe('processCaptures', () => {
  it('captures with the Own-Own-Enemy pattern formed by the moved piece', () => {
    const board = empty();
    board[1][0] = 'red';
    board[1][1] = 'red'; // just moved here
    board[1][2] = 'blue';
    const { newBoard, captured } = processCaptures(board, { r: 1, c: 1 }, 'red');
    expect(captured).toEqual([{ r: 1, c: 2 }]);
    expect(newBoard[1][2]).toBeNull();
  });

  it('captures with the Enemy-Own-Own pattern', () => {
    const board = empty();
    board[1][0] = 'blue';
    board[1][1] = 'red'; // just moved here
    board[1][2] = 'red';
    const { captured } = processCaptures(board, { r: 1, c: 1 }, 'red');
    expect(captured).toEqual([{ r: 1, c: 0 }]);
  });

  it('captures vertically as well as horizontally', () => {
    const board = empty();
    board[0][1] = 'red';
    board[1][1] = 'red'; // just moved here
    board[2][1] = 'blue';
    const { captured } = processCaptures(board, { r: 1, c: 1 }, 'red');
    expect(captured).toEqual([{ r: 2, c: 1 }]);
  });

  it('does NOT capture on safe approach (Enemy-Enemy-You)', () => {
    const board = empty();
    board[1][0] = 'blue';
    board[1][1] = 'blue';
    board[1][2] = 'red'; // red moved next to two adjacent blues
    const { captured } = processCaptures(board, { r: 1, c: 2 }, 'red');
    expect(captured).toEqual([]);
  });

  it('grants full-line immunity when the line has 4 pieces', () => {
    const board = empty();
    board[0] = ['red', 'red', 'blue', 'blue']; // pattern exists at cols 0-2
    const { captured } = processCaptures(board, { r: 0, c: 1 }, 'red');
    expect(captured).toEqual([]);
  });

  it('only evaluates lines through the moved piece', () => {
    // A pre-existing capture pattern in row 1 must not trigger when the
    // player moves a different piece in row 2.
    const board = empty();
    board[1][0] = 'red';
    board[1][1] = 'red';
    board[1][2] = 'blue';
    board[2][3] = 'red'; // moved here
    const { captured } = processCaptures(board, { r: 2, c: 3 }, 'red');
    expect(captured).toEqual([]);
  });
});
