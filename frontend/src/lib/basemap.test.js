import { test, expect } from 'vitest'
import { nullSafe } from './basemap.js'

test('missing feature numbers fail a filter comparison instead of warning', () => {
  expect(nullSafe(['all', ['>=', ['get', 'rank'], 7], ['<', ['get', 'rank'], 20]])).toEqual(
    ['all', ['>=', ['coalesce', ['get', 'rank'], -1e9], 7], ['<', ['coalesce', ['get', 'rank'], 1e9], 20]])
  expect(nullSafe(['==', ['get', 'class'], 'country'])).toEqual(['==', ['get', 'class'], 'country'])
})
