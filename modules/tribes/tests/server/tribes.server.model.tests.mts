import { expect } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import type {
  TribeDocument,
  TribeModel,
  TribeRecord,
} from '../../../../testutils/server/model-contracts.mts';
/**
 * Module dependencies.
 */
import mongoose from 'mongoose';
import config from './../../../../config/config.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
const Tribe = mongoose.model<TribeRecord, TribeModel>('Tribe');
/**
 * Globals
 */
let tribe1: TribeRecord;
// let tribe2;
let tribe3: TribeRecord;
/**
 * Unit tests
 */
describe('Tribe Model Unit Tests:', function () {
  before(function () {
    tribe1 = {
      label: 'Tribe label',
    };
    /*
        tribe2 = new Tribe({
          label: 'Tribe label',
        });
        */
    tribe3 = {
      label: 'Different tribe label',
    };
  });
  afterEach(utils.clearDatabase);
  it('accepts whole member counts and rejects fractional or negative counts', async () => {
    for (const count of [0, 1, 100]) {
      await new Tribe({ label: 'Fictional circle', count }).validate();
    }
    for (const count of [1.5, -1]) {
      await new Tribe({ label: 'Fictional circle', count }).validate().then(
        () => {
          throw new Error('Expected count validation to fail');
        },
        error => {
          expect(error.errors.count).to.exist;
          if (count === 1.5) {
            expect(error.errors.count.message).toBe(
              'Error, expected `count` to be an integer. Value: `1.5`',
            );
          }
        },
      );
    }
  });
  it('should give new circles varied dark colours readable with white text', function () {
    const random = stubMethod(Math, 'random');
    const colours = new Set();
    try {
      for (let index = 0; index < 100; index += 1) {
        random.mockReturnValue(index / 100);
        const colour = new Tribe({ label: `Circle ${index}` }).color;
        expect(colour!).toMatch(/^[0-9a-f]{6}$/);
        colours.add(colour);
        const channels = [0, 2, 4].map(offset => {
          const value = parseInt(colour!.slice(offset, offset + 2), 16) / 255;
          return value <= 0.04045
            ? value / 12.92
            : ((value + 0.055) / 1.055) ** 2.4;
        });
        const luminance =
          0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
        const contrastWithWhite = 1.05 / (luminance + 0.05);
        expect(contrastWithWhite).toBeGreaterThan(4.5);
      }
    } finally {
      random.mockRestore();
    }
    expect(colours.size).toBeGreaterThan(7);
  });
  it('should preserve an explicitly supplied circle colour', function (done) {
    const tribe = new Tribe({ label: 'Existing circle', color: 'abcdef' });
    tribe
      .save()
      .then(() => {
        Tribe.findById(tribe._id)
          .then((savedTribe: TribeDocument | null) => {
            expect(savedTribe!.color!).toBe('abcdef');
            done();
          })
          .catch(done);
      })
      .catch(done);
  });
  describe('Method Save', function () {
    it('should begin with no tribes', function (done) {
      Tribe.find({})
        .then((tribes: TribeDocument[]) => {
          expect(tribes).toHaveLength(0);
          done();
        })
        .catch(done);
    });
    it('should be able to save without problems', function (done) {
      const _tribe = new Tribe(tribe1);
      _tribe
        .save()
        .then(() => {
          _tribe
            .deleteOne()
            .then(() => {
              done();
            })
            .catch(done);
        })
        .catch(done);
    });
    it('should be able to save without problems and have correct default values', function (done) {
      const _tribe = new Tribe(tribe1);
      _tribe
        .save()
        .then(() => {
          expect(_tribe.synonyms!).toBeInstanceOf(Array);
          expect(_tribe.synonyms!.length).toEqual(0);
          expect(_tribe.labelHistory!).toBeInstanceOf(Array);
          expect(_tribe.labelHistory!.length).toEqual(0);
          expect(_tribe.slugHistory!).toBeInstanceOf(Array);
          expect(_tribe.slugHistory!.length).toEqual(0);
          expect(_tribe.slug!).toBe('tribe-label');
          expect(_tribe.count!).toEqual(0);
          expect(_tribe.color).to.exist;
          expect(_tribe.color!).not.toContain('#');
          expect(_tribe.color!).toMatch(/^[0-9a-f]+$/i);
          expect(_tribe.created).to.exist;
          done();
        })
        .catch(done);
    });
    it('should accept an existing hexadecimal colour outside the default palette', function (done) {
      const _tribe = new Tribe({ label: 'Palette exception', color: 'e74c3c' });
      _tribe
        .save()
        .then(saved => {
          expect(saved.color!).toBe('e74c3c');
          done();
        })
        .catch(done);
    });
    it('should reject a description longer than 4000 characters', function (done) {
      const _tribe = new Tribe({
        label: 'Long description',
        description: 'x'.repeat(4001),
      });
      _tribe
        .save()
        .then(() => done(new Error('expected the description to be rejected')))
        .catch((err: { errors: { description: { message: string } } }) => {
          expect(err.errors.description.message).toBe(
            'Please keep the description under 4000 characters.',
          );
          done();
        });
    });
    it('should reject a colour that is not hexadecimal', function (done) {
      const _tribe = new Tribe({ label: 'Bad colour', color: 'zzzzzz' });
      _tribe
        .save()
        .then(() => done(new Error('expected the colour to be rejected')))
        .catch((err: { errors: { color: { message: string } } }) => {
          expect(err.errors.color.message).toBe(
            'Please choose a valid colour.',
          );
          done();
        });
    });
    /*
        // Disabled reason: flaky test
        it('should fail to save an existing tribe again', function (done) {
          const _tribe = new Tribe(tribe1);
          const _tribe2 = new Tribe(tribe2);

          _tribe.save().then(function () {

            _tribe2.save().then(function () {

              should.exist(err);
              done();
            
}).catch(function (err) {
  if (typeof stepDone === 'function') return stepDone(err);
  if (typeof done === 'function') return done(err);
  throw err;
});
          
}).catch(err => done(err));
        });
        */
    it('should confirm that saving tribe model doesnt change the color', function (done) {
      const _tribe = new Tribe(tribe1);
      _tribe
        .save()
        .then(() => {
          const colorBefore = _tribe.color!;
          _tribe.label = 'test';
          _tribe
            .save()
            .then(() => {
              const colorAfter = _tribe.color!;
              expect(colorBefore).toBe(colorAfter);
              done();
            })
            .catch(done);
        })
        .catch(done);
    });
    it('should be able to save 2 different tribes', function (done) {
      const _tribe = new Tribe(tribe1);
      const _tribe3 = new Tribe(tribe3);
      _tribe
        .save()
        .then(() => {
          _tribe3
            .save()
            .then(() => {
              done();
            })
            .catch(done);
        })
        .catch(done);
    });
    it('should show error when trying to save tribe with invalid attribution URL', function (done) {
      const _tribe = new Tribe(tribe1);
      _tribe.attribution_url = 'this-is-not-URL';
      _tribe
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
  });
  describe('Slug generator', function () {
    it('should generate slug for label with accents and special symbols', function (done) {
      const _tribe = new Tribe(tribe1);
      _tribe.label = 'Hyvää päivää, herra Hüü!';
      _tribe
        .save()
        .then(() => {
          expect(_tribe.slug!).toBe('hyvaa-paivaa-herra-huu');
          done();
        })
        .catch(done);
    });
    it('should generate slug from unicode label', function (done) {
      const _tribe = new Tribe(tribe1);
      _tribe.label = 'unicode ♥';
      _tribe
        .save()
        .then(() => {
          expect(_tribe.slug!).toBe('unicode-love');
          done();
        })
        .catch(done);
    });
  });
  describe('Label Validation', function () {
    it('should be able to show an error when try to save without label', function (done) {
      const _tribe = new Tribe(tribe1);
      _tribe.label = '';
      _tribe
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should be able to show an error when try to save with not allowed label', function (done) {
      const _tribe = new Tribe(tribe1);
      _tribe.label = config.illegalStrings[0];
      _tribe
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should be able to show an error when trying to save tribe label beginning with .', function (done) {
      const _tribe = new Tribe(tribe1);
      _tribe.label = '.label';
      _tribe
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should be able to show an error when trying to save tribe label end with .', function (done) {
      const _tribe = new Tribe(tribe1);
      _tribe.label = 'label.';
      _tribe
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should save label with dot', function (done) {
      const _tribe = new Tribe(tribe1);
      _tribe.label = 'lab.el';
      _tribe
        .save()
        .then(() => {
          done();
        })
        .catch(done);
    });
    it('should be able to show an error when trying to save label shorter than 2 character', function (done) {
      const _tribe = new Tribe(tribe1);
      _tribe.label = 's';
      _tribe
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should save label with all capital letters', function (done) {
      const _tribe = new Tribe(tribe1);
      _tribe.label = 'LABEL';
      _tribe
        .save()
        .then(() => {
          done();
        })
        .catch(done);
    });
    it('should be able to show an error when trying to save a label without at least one alpha character', function (done) {
      const _tribe = new Tribe(tribe1);
      _tribe.label = '1234567890';
      _tribe
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should be able to show an error when trying to save a label longer than 255 characters', function (done) {
      const _tribe = new Tribe(tribe1);
      _tribe.label = 'l'.repeat(256);
      _tribe
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
  });
});
