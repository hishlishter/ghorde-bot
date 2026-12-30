export class AuctionError extends Error {
  constructor(message, code = 'AUCTION_ERROR') {
    super(message);
    this.name = 'AuctionError';
    this.code = code;
  }
}

export class RchdError extends Error {
  constructor(message, code = 'RCHD_ERROR') {
    super(message);
    this.name = 'RchdError';
    this.code = code;
  }
}
